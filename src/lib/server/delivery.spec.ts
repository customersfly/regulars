import { sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { findRow, messagesFor } from '../../tests/support/db';
import { EMAIL_THROTTLED, SMS_STOP, SMS_THROTTLED } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit, rateLimitCount } from '../../tests/support/rate-limit';
import {
  makeBroadcast,
  makeCustomer,
  makeRestaurant,
  makeRun,
  makeWelcomedOffer
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { customer } from './db/schema';
import {
  claimLedger,
  deliver,
  heldBudget,
  recordLedger,
  sendBudget,
  signupBudget,
  type Leg,
  type SmsBudget
} from './delivery';

/**
 * One message to one guest, at `deliver`'s interface: what an answer from
 * Resend or Twilio means for the ledger, the opt-out cache and the SMS spend.
 * This file is the one owner of those meanings; the callers' specs cover
 * selection and lifecycle and do not prove them again.
 */

const EMAIL = { subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
const TEXT = { body: 'Hi' };

/** A guest holding a welcome offer, who agreed to texts; and ledgers about that offer. */
async function scene(over: { phone?: string } = {}) {
  const { rest, welcome, cust, off } = await makeWelcomedOffer(
    {},
    {},
    { smsConsentAt: new Date(), ...over }
  );
  const base = { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id };
  return {
    rest,
    cust,
    off,
    /** A reminder about the scene's offer, claimed before the send. */
    claimed: (channel: 'email' | 'sms', kind: 'reminder' | 'review-request' = 'reminder') =>
      claimLedger({ ...base, offerId: off.id, kind, channel }),
    /** The welcome, recorded after the send. */
    recorded: (channel: 'email' | 'sms') =>
      recordLedger({ ...base, offerId: off.id, kind: 'initial', channel })
  };
}

type Scene = Awaited<ReturnType<typeof scene>>;
type Ledger = ReturnType<typeof claimLedger>;

const emailLeg = (s: Scene, ledger: Ledger, recheck?: () => Promise<boolean>): Leg => ({
  channel: 'email',
  to: s.cust.email,
  render: () => EMAIL,
  ledger,
  recheck
});

const smsLeg = (
  s: Scene,
  ledger: Ledger,
  over: { budget?: SmsBudget; recheck?: () => Promise<boolean> } = {}
): Leg => ({
  channel: 'sms',
  phone: s.cust.phone,
  customerId: s.cust.id,
  budget: over.budget ?? sendBudget(s.rest.id),
  render: () => TEXT,
  ledger,
  recheck: over.recheck
});

/** The restaurant's SMS spend counter: what a billed text costs and a refund returns. */
async function spent(restaurantId: string): Promise<number> {
  return (await rateLimitCount(`sms:rest:${restaurantId}`)) ?? 0;
}

describe('deliver, by email', () => {
  test('claims the row pending before calling Resend, then settles it with the handle', async ({
    email
  }) => {
    const s = await scene();
    let during: string | undefined;
    email.sendEmail.mockImplementationOnce(async () => {
      during = (await messagesFor({ offerId: s.off.id }))[0]?.status;
      return { ok: true, id: 're_1' };
    });

    const outcome = await deliver(emailLeg(s, s.claimed('email')));

    expect(during).toBe('pending');
    expect(outcome).toEqual({ status: 'sent', providerId: 're_1' });
    const [row] = await messagesFor({ offerId: s.off.id });
    expect(row).toMatchObject({ status: 'sent', providerId: 're_1', recipient: s.cust.email });
    expect(row.sentAt).toBeInstanceOf(Date);
    // Bumping attempts belongs to the admin retry.
    expect(row.attempts).toBe(1);
  });

  test('keeps a refusal on its merits as failed, for the admin', async ({ email }) => {
    const s = await scene();
    email.sendEmail.mockResolvedValueOnce({ ok: false, error: 'x'.repeat(400) });

    const outcome = await deliver(emailLeg(s, s.claimed('email')));

    expect(outcome.status).toBe('failed');
    const [row] = await messagesFor({ offerId: s.off.id });
    expect(row).toMatchObject({ status: 'failed', sentAt: null });
    // A provider's words are unbounded; the row's are not.
    expect(row.error).toHaveLength(200);
  });

  test.for([
    ['declines on our limits', EMAIL_THROTTLED, 'throttled'],
    ['was never reached', { ok: false, skipped: true, error: 'no key' }, 'not-configured']
  ] as const)('gives the claim back when Resend %s', async ([, answer, reason], { email }) => {
    const s = await scene();
    email.sendEmail.mockResolvedValueOnce(answer);

    expect(await deliver(emailLeg(s, s.claimed('email')))).toMatchObject({
      status: 'unsent',
      reason
    });
    // Still owed: the next pass claims it again.
    expect(await messagesFor({ offerId: s.off.id })).toEqual([]);
  });

  test('settles a claim the re-check refuses as skipped, without calling the provider', async ({
    email
  }) => {
    const s = await scene();

    const outcome = await deliver(emailLeg(s, s.claimed('email'), async () => false));

    expect(outcome).toEqual({ status: 'skipped', reason: 'ineligible' });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(await messagesFor({ offerId: s.off.id })).toMatchObject([{ status: 'skipped' }]);
  });
});

describe('the claim', () => {
  test('is taken once per stage and channel, a failed row included', async ({ email }) => {
    // What makes the hourly job safe to run twice; re-sending a failure is the admin's call.
    const s = await scene();
    email.sendEmail.mockResolvedValueOnce({ ok: false, error: 'bounced' });
    await deliver(emailLeg(s, s.claimed('email')));
    email.sendEmail.mockClear();

    expect(await deliver(emailLeg(s, s.claimed('email')))).toEqual({ status: 'lost-claim' });
    expect(email.sendEmail).not.toHaveBeenCalled();

    // Another stage or another channel is its own claim.
    expect((await deliver(emailLeg(s, s.claimed('email', 'review-request')))).status).toBe('sent');
    expect((await deliver(smsLeg(s, s.claimed('sms')))).status).toBe('sent');
  });

  test('is scoped to its run, so a later run reaches the same guest again', async ({ email }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const cust = await makeCustomer(rest.id);
    const first = await makeRun(broadcast.id, { status: 'done' });
    const second = await makeRun(broadcast.id);
    const leg = (runId: string): Leg => ({
      channel: 'email',
      to: cust.email,
      render: () => EMAIL,
      ledger: claimLedger({
        channel: 'email',
        kind: 'initial',
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: broadcast.id,
        runId
      })
    });

    expect((await deliver(leg(first.id))).status).toBe('sent');
    expect(await deliver(leg(first.id))).toEqual({ status: 'lost-claim' });
    expect((await deliver(leg(second.id))).status).toBe('sent');
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });
});

describe('deliver, by text', () => {
  test('dials E.164 and spends the budget on a billed send', async ({ sms }) => {
    const s = await scene({ phone: '(212) 555-0142' });

    const outcome = await deliver(smsLeg(s, s.claimed('sms')));

    expect(outcome.status).toBe('sent');
    expect(sms.sendSms).toHaveBeenCalledWith('+12125550142', TEXT);
    expect(await messagesFor({ offerId: s.off.id })).toMatchObject([
      { status: 'sent', recipient: '+12125550142' }
    ]);
    expect(await spent(s.rest.id)).toBe(1);
  });

  test('caches a STOP and settles it skipped, never failed, keeping the spend', async ({ sms }) => {
    const s = await scene();
    sms.sendSms.mockResolvedValueOnce(SMS_STOP);

    const outcome = await deliver(smsLeg(s, s.claimed('sms')));

    expect(outcome).toEqual({ status: 'skipped', reason: 'opted-out' });
    // The admin reads the code on the row.
    expect(await messagesFor({ offerId: s.off.id })).toMatchObject([
      { status: 'skipped', error: '21610: recipient opted out' }
    ]);
    expect((await findRow(customer, s.cust.id)).smsOptedOutAt).toBeInstanceOf(Date);
    // Billed: Twilio took the call.
    expect(await spent(s.rest.id)).toBe(1);
  });

  test('keeps a billed failure with Twilio’s code, and spends the budget', async ({ sms }) => {
    const s = await scene();
    sms.sendSms.mockResolvedValueOnce({ ok: false, error: 'not a valid number', code: 21211 });

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({
      status: 'failed',
      error: '21211: not a valid number'
    });
    expect(await messagesFor({ offerId: s.off.id })).toMatchObject([{ status: 'failed' }]);
    expect(await spent(s.rest.id)).toBe(1);
  });

  test('releases the claim and refunds the budget when Twilio throttles', async ({ sms }) => {
    const s = await scene();
    sms.sendSms.mockResolvedValueOnce(SMS_THROTTLED);

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toMatchObject({
      status: 'unsent',
      reason: 'throttled'
    });
    expect(await messagesFor({ offerId: s.off.id })).toEqual([]);
    expect(await spent(s.rest.id)).toBe(0);
  });

  test('settles an undialable number skipped, spending no budget', async ({ sms }) => {
    const s = await scene({ phone: '555' });

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({
      status: 'skipped',
      reason: 'unusable-number'
    });
    expect(sms.sendSms).not.toHaveBeenCalled();
    // Settled, not left alone: an unsettled leg is owed again on every pass.
    expect(await messagesFor({ offerId: s.off.id })).toMatchObject([
      { status: 'skipped', recipient: '555' }
    ]);
    expect(await spent(s.rest.id)).toBe(0);
  });

  test('writes nothing when the day’s budget is gone', async ({ sms }) => {
    const s = await scene();
    await exhaustRateLimit('sms:global');

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({
      status: 'no-budget',
      reason: 'exhausted'
    });
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await messagesFor({ offerId: s.off.id })).toEqual([]);
  });

  test('refunds the budget whenever nothing was billed, a budget the caller took included', async ({
    sms
  }) => {
    const s = await scene();
    await deliver(smsLeg(s, s.claimed('sms')));
    expect(await spent(s.rest.id)).toBe(1);

    // Another sender holds the leg.
    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({ status: 'lost-claim' });
    expect(await spent(s.rest.id)).toBe(1);

    // The re-check refuses.
    await deliver(smsLeg(s, s.claimed('sms', 'review-request'), { recheck: async () => false }));
    expect(await spent(s.rest.id)).toBe(1);

    // Taken by the caller before the leg (a run does, before minting the offer), then never billed.
    const other = await scene();
    const budget = sendBudget(other.rest.id);
    expect(await budget.take(other.cust.phone)).toBe(true);
    sms.sendSms.mockResolvedValueOnce({ ok: false, error: 'SMS is not configured', skipped: true });
    await deliver(smsLeg(other, other.claimed('sms'), { budget: heldBudget(budget) }));
    expect(await spent(other.rest.id)).toBe(0);
  });
});

describe('deliver, recorded after the send (the welcome)', () => {
  test('writes the row with the outcome, since nothing claimed it first', async ({ email }) => {
    const s = await scene();

    await deliver(emailLeg(s, s.recorded('email')));

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await messagesFor({ offerId: s.off.id })).toMatchObject([
      { status: 'sent', kind: 'initial', channel: 'email' }
    ]);
  });

  test('writes a throttled text and one the day’s budget refused as failed: there is no owed state', async ({
    sms
  }) => {
    const throttled = await scene();
    sms.sendSms.mockResolvedValueOnce(SMS_THROTTLED);
    await deliver(smsLeg(throttled, throttled.recorded('sms')));

    // With the provider's own words, for the admin.
    expect(await messagesFor({ offerId: throttled.off.id })).toMatchObject([
      { status: 'failed', error: '20429: Too many requests' }
    ]);
    expect(await spent(throttled.rest.id)).toBe(0);

    const refused = await scene();
    await exhaustRateLimit('sms:global');
    sms.sendSms.mockClear();
    await deliver(smsLeg(refused, refused.recorded('sms')));

    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await messagesFor({ offerId: refused.off.id })).toMatchObject([
      { status: 'failed', channel: 'sms' }
    ]);
  });

  test('writes nothing for an abuse refusal, an opt-out or an undialable number', async ({
    sms
  }) => {
    const s = await scene();
    const abuse: SmsBudget = { take: async () => 'abuse', refund: async () => {} };
    await deliver(smsLeg(s, s.recorded('sms'), { budget: abuse }));

    sms.sendSms.mockResolvedValueOnce(SMS_STOP);
    await deliver(smsLeg(s, s.recorded('sms')));

    const unusable = await scene({ phone: '555' });
    await deliver(smsLeg(unusable, unusable.recorded('sms')));

    expect(await messagesFor({ offerId: s.off.id })).toEqual([]);
    expect(await messagesFor({ offerId: unusable.off.id })).toEqual([]);
  });

  test('never throws when the row cannot be written: the guest’s signup must not break', async ({
    email
  }) => {
    // A delivery that went out is a fact whether or not we wrote it down.
    const s = await scene();
    const orphan = recordLedger({
      channel: 'email',
      kind: 'initial',
      restaurantId: s.rest.id,
      customerId: s.cust.id,
      // No such campaign: the insert fails on its foreign key.
      campaignId: '00000000-0000-4000-8000-000000000000'
    });

    expect((await deliver(emailLeg(s, orphan))).status).toBe('sent');
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await messagesFor({ customerId: s.cust.id })).toEqual([]);
  });
});

describe('the SMS spend', () => {
  const take = (restaurantId: string, opts?: { demo?: boolean }) =>
    sendBudget(restaurantId, opts).take('+12125550100');

  test('refuses a restaurant that has spent its day, and only that restaurant', async ({
    db: _db
  }) => {
    await exhaustRateLimit('sms:rest:rest-1');
    expect(await take('rest-1')).toBe('exhausted');
    expect(await take('rest-2')).toBe(true);
    await clearRateLimit('sms:rest:rest-2');

    // Everyone, once the global ceiling is spent, without charging the restaurant.
    await exhaustRateLimit('sms:global');
    expect(await take('rest-2')).toBe('exhausted');
    expect(await take('rest-2')).toBe('exhausted');
    expect(await rateLimitCount('sms:rest:rest-2')).toBe(0);
  });

  test('holds the demo to a tighter day than a real restaurant', async ({ db }) => {
    // The demo's signup form is the one public surface that texts strangers on demand.
    await take('demo-rest', { demo: true });
    await take('real-rest');
    await db.execute(sql`update rate_limit set count = 100 where key like 'sms:rest:%'`);
    expect(await take('demo-rest', { demo: true })).toBe('exhausted');
    expect(await take('real-rest')).toBe(true);
  });

  test('refunds both keys, never below zero', async ({ db: _db }) => {
    const budget = sendBudget('rest-1');
    await budget.take('+12125550100');
    await budget.refund();
    await budget.refund();
    expect(await rateLimitCount('sms:rest:rest-1')).toBe(0);
    expect(await rateLimitCount('sms:global')).toBe(0);
  });

  test('caps one number and one browser at signup, before the day’s spend', async ({ db: _db }) => {
    const signup = (to: string, ip = '203.0.113.9') => signupBudget(ip, 'rest-1').take(to);
    for (let i = 0; i < 3; i++) expect(await signup('+15551234567')).toBe(true);
    await clearRateLimit('sms:rest:rest-1');
    await clearRateLimit('sms:global');

    // A bot hammering one number must not burn the restaurant's day.
    expect(await signup('+15551234567')).toBe('abuse');
    expect(await rateLimitCount('sms:rest:rest-1')).toBeNull();

    // Two more numbers use up the browser's five.
    expect(await signup('+15559876543')).toBe(true);
    expect(await signup('+15559876544')).toBe(true);
    expect(await signup('+15559876545')).toBe('abuse');
    expect(await signup('+15559876545', '198.51.100.4')).toBe(true);

    // The day's ceilings are the scheduled sends' too, and a refusal says so:
    // 'exhausted', not 'abuse', since the welcome ledgers it for a real guest.
    await exhaustRateLimit('sms:rest:rest-1');
    expect(await signup('+15550001111', '192.0.2.1')).toBe('exhausted');
  });
});
