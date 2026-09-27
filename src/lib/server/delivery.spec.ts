import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { findRow, resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, smsSpy } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit, rateLimitCount } from '../../tests/support/rate-limit';
import {
  makeBroadcast,
  makeCustomer,
  makeRestaurant,
  makeRun,
  makeWelcomedOffer
} from '../../tests/support/seed';
import { customer, message } from './db/schema';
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
 * The callers' specs cover selection and lifecycle.
 */

const EMAIL = { subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
const TEXT = { body: 'Hi' };

async function scene(over: { phone?: string } = {}) {
  const { rest, welcome, cust, off } = await makeWelcomedOffer(
    {},
    {},
    { smsConsentAt: new Date(), ...over }
  );
  const base = {
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id,
    offerId: off.id
  };
  return {
    rest,
    cust,
    /** A reminder about the scene's offer, claimed before the send. */
    claimed: (channel: 'email' | 'sms', kind: 'reminder' | 'review-request' = 'reminder') =>
      claimLedger({ ...base, kind, channel }),
    recorded: (channel: 'email' | 'sms') => recordLedger({ ...base, kind: 'initial', channel })
  };
}

type Scene = Awaited<ReturnType<typeof scene>>;
type Ledger = ReturnType<typeof claimLedger>;

const emailLeg = (
  s: Scene,
  ledger: Ledger,
  over: { recheck?: () => Promise<boolean> } = {}
): Leg => ({ channel: 'email', to: s.cust.email, render: () => EMAIL, ledger, ...over });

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

async function rows() {
  const db = await testDb();
  return db.select().from(message);
}

/** The restaurant's SMS spend counter: what a billed text costs and a refund returns. */
async function spent(restaurantId: string): Promise<number> {
  return (await rateLimitCount(`sms:rest:${restaurantId}`)) ?? 0;
}

describe('deliver, by email', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('claims the row pending before calling Resend, then settles it with the handle', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    let during: string | undefined;
    sendEmail.mockImplementationOnce(async () => {
      during = (await rows())[0]?.status;
      return { ok: true, id: 're_1' };
    });

    const outcome = await deliver(emailLeg(s, s.claimed('email')));

    expect(during).toBe('pending');
    expect(outcome).toEqual({ status: 'sent', providerId: 're_1' });
    const [row] = await rows();
    expect(row).toMatchObject({ status: 'sent', providerId: 're_1', recipient: s.cust.email });
    expect(row.sentAt).toBeInstanceOf(Date);
    // Bumping attempts belongs to the admin retry.
    expect(row.attempts).toBe(1);
  });

  it('keeps a refusal on its merits as failed, for the admin', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, error: 'invalid address' });

    const outcome = await deliver(emailLeg(s, s.claimed('email')));

    expect(outcome).toEqual({ status: 'failed', error: 'invalid address' });
    expect(await rows()).toMatchObject([
      { status: 'failed', error: 'invalid address', sentAt: null }
    ]);
  });

  it('gives the claim back when Resend declines on our limits, or was never reached', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });
    expect(await deliver(emailLeg(s, s.claimed('email')))).toMatchObject({
      status: 'unsent',
      reason: 'throttled'
    });
    // Still owed: the next pass claims it again.
    expect(await rows()).toEqual([]);

    sendEmail.mockResolvedValueOnce({ ok: false, skipped: true, error: 'Email is not configured' });
    expect(await deliver(emailLeg(s, s.claimed('email')))).toMatchObject({
      status: 'unsent',
      reason: 'not-configured'
    });
    expect(await rows()).toEqual([]);
  });

  it('settles a claim the re-check refuses as skipped, without calling the provider', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();

    const outcome = await deliver(emailLeg(s, s.claimed('email'), { recheck: async () => false }));

    expect(outcome).toEqual({ status: 'skipped', reason: 'ineligible' });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rows()).toMatchObject([
      { status: 'skipped', error: 'offer state changed before send' }
    ]);
  });
});

describe('the claim', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('is taken once per stage and channel, a failed row included', async () => {
    // What makes the hourly job safe to run twice; re-sending a failure is the admin's call.
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, error: 'bounced' });
    await deliver(emailLeg(s, s.claimed('email')));
    sendEmail.mockClear();

    expect(await deliver(emailLeg(s, s.claimed('email')))).toEqual({ status: 'lost-claim' });
    expect(sendEmail).not.toHaveBeenCalled();

    // Another stage or another channel is its own claim.
    expect((await deliver(emailLeg(s, s.claimed('email', 'review-request')))).status).toBe('sent');
    expect((await deliver(smsLeg(s, s.claimed('sms')))).status).toBe('sent');
  });

  it('is scoped to its run, so a later run reaches the same guest again', async () => {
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
  });
});

describe('deliver, by text', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('dials E.164 and spends the budget on a billed send', async () => {
    const s = await scene({ phone: '(212) 555-0142' });
    const { sendSms } = await smsSpy();

    const outcome = await deliver(smsLeg(s, s.claimed('sms')));

    expect(outcome.status).toBe('sent');
    expect(sendSms).toHaveBeenCalledWith('+12125550142', TEXT);
    expect(await rows()).toMatchObject([{ status: 'sent', recipient: '+12125550142' }]);
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('caches a STOP and settles it skipped, never failed', async () => {
    const s = await scene();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'unsubscribed recipient', code: 21610 });

    const outcome = await deliver(smsLeg(s, s.claimed('sms')));

    expect(outcome).toEqual({ status: 'skipped', reason: 'opted-out' });
    expect(await rows()).toMatchObject([
      { status: 'skipped', error: '21610: recipient opted out' }
    ]);
    expect((await findRow(customer, s.cust.id)).smsOptedOutAt).toBeInstanceOf(Date);
    // Billed: Twilio took the call.
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('keeps a billed failure, with Twilio’s code, and spends the budget', async () => {
    const s = await scene();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'not a valid number', code: 21211 });

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({
      status: 'failed',
      error: '21211: not a valid number'
    });
    expect(await rows()).toMatchObject([{ status: 'failed', error: '21211: not a valid number' }]);
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('releases the claim and refunds the budget when Twilio throttles', async () => {
    const s = await scene();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({
      ok: false,
      error: 'Too many requests',
      code: 20429,
      rateLimited: true
    });

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toMatchObject({
      status: 'unsent',
      reason: 'throttled'
    });
    expect(await rows()).toEqual([]);
    expect(await spent(s.rest.id)).toBe(0);
  });

  it('settles an undialable number skipped, spending no budget', async () => {
    const s = await scene({ phone: '555' });
    const { sendSms } = await smsSpy();

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({
      status: 'skipped',
      reason: 'unusable-number'
    });
    expect(sendSms).not.toHaveBeenCalled();
    expect(await rows()).toMatchObject([
      { status: 'skipped', error: 'unusable phone number', recipient: '555' }
    ]);
    expect(await spent(s.rest.id)).toBe(0);
  });

  it('writes nothing when the day’s budget is gone', async () => {
    const s = await scene();
    await exhaustRateLimit('sms:global');

    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({
      status: 'no-budget',
      reason: 'exhausted'
    });
    expect(await rows()).toEqual([]);
  });

  it('refunds the budget whenever nothing was billed', async () => {
    const s = await scene();
    // Another sender holds the leg.
    await deliver(smsLeg(s, s.claimed('sms')));
    expect(await spent(s.rest.id)).toBe(1);
    expect(await deliver(smsLeg(s, s.claimed('sms')))).toEqual({ status: 'lost-claim' });
    expect(await spent(s.rest.id)).toBe(1);

    // The re-check refuses.
    await deliver(smsLeg(s, s.claimed('sms', 'review-request'), { recheck: async () => false }));
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('refunds a budget the caller took, when nothing was billed', async () => {
    const s = await scene();
    const budget = sendBudget(s.rest.id);
    expect(await budget.take('+12125550100')).toBe(true);
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'SMS is not configured', skipped: true });

    await deliver(smsLeg(s, s.claimed('sms'), { budget: heldBudget(budget) }));

    expect(await spent(s.rest.id)).toBe(0);
  });
});

describe('deliver, recorded after the send', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('writes the row with the outcome, since nothing claimed it first', async () => {
    const s = await scene();

    await deliver(emailLeg(s, s.recorded('email')));

    expect(await rows()).toMatchObject([{ status: 'sent', kind: 'initial', channel: 'email' }]);
  });

  it('writes a throttled send as failed, with the provider’s words: there is no owed state', async () => {
    const s = await scene();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({
      ok: false,
      error: 'Too many requests',
      code: 20429,
      rateLimited: true
    });

    await deliver(smsLeg(s, s.recorded('sms')));

    expect(await rows()).toMatchObject([{ status: 'failed', error: '20429: Too many requests' }]);
    expect(await spent(s.rest.id)).toBe(0);
  });

  it('writes a text the day’s budget refused as failed, for the admin', async () => {
    const s = await scene();
    await exhaustRateLimit('sms:global');

    await deliver(smsLeg(s, s.recorded('sms')));

    expect(await rows()).toMatchObject([{ status: 'failed', channel: 'sms' }]);
  });

  it('writes nothing for an abuse refusal, an opt-out or an undialable number', async () => {
    const s = await scene();
    const abuse: SmsBudget = { take: async () => 'abuse', refund: async () => {} };
    await deliver(smsLeg(s, s.recorded('sms'), { budget: abuse }));

    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'unsubscribed recipient', code: 21610 });
    await deliver(smsLeg(s, s.recorded('sms')));

    const unusable = await scene({ phone: '555' });
    await deliver(smsLeg(unusable, unusable.recorded('sms')));

    expect(await rows()).toEqual([]);
  });

  it('never throws when the row cannot be written: the guest’s signup must not break', async () => {
    const s = await scene();
    const orphan = recordLedger({
      channel: 'email',
      kind: 'initial',
      restaurantId: s.rest.id,
      customerId: s.cust.id,
      campaignId: '00000000-0000-4000-8000-000000000000'
    });

    expect((await deliver(emailLeg(s, orphan))).status).toBe('sent');
    expect(await rows()).toEqual([]);
  });
});

describe('the SMS spend', () => {
  beforeEach(resetDb);

  const take = (restaurantId: string, opts?: { demo?: boolean }) =>
    sendBudget(restaurantId, opts).take('+12125550100');

  it('refuses a restaurant that has spent its day, and only that restaurant', async () => {
    await take('rest-1');
    await exhaustRateLimit('sms:rest:rest-1');
    expect(await take('rest-1')).toBe('exhausted');
    expect(await take('rest-2')).toBe(true);
  });

  it('refuses everyone once the global ceiling is spent, without charging the restaurant', async () => {
    await exhaustRateLimit('sms:global');
    expect(await take('rest-2')).toBe('exhausted');
    expect(await take('rest-2')).toBe('exhausted');
    expect(await rateLimitCount('sms:rest:rest-2')).toBe(0);
  });

  it('holds the demo to a tighter day than a real restaurant', async () => {
    // The demo's signup form is the one public surface that texts strangers on demand.
    const db = await testDb();
    await take('demo-rest', { demo: true });
    await take('real-rest');
    await db.execute(sql`update rate_limit set count = 100 where key like 'sms:rest:%'`);
    expect(await take('demo-rest', { demo: true })).toBe('exhausted');
    expect(await take('real-rest')).toBe(true);
  });

  it('refunds both keys, never below zero', async () => {
    const budget = sendBudget('rest-1');
    await budget.take('+12125550100');
    await budget.refund();
    await budget.refund();
    expect(await rateLimitCount('sms:rest:rest-1')).toBe(0);
    expect(await rateLimitCount('sms:global')).toBe(0);
  });

  it('caps one number and one browser at signup, before the day’s spend', async () => {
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
  });

  it('shares the day’s ceilings with the scheduled sends, and says so', async () => {
    // 'exhausted', not 'abuse': the welcome ledgers this one, since the guest was real.
    await exhaustRateLimit('sms:rest:rest-1');
    expect(await signupBudget('203.0.113.9', 'rest-1').take('+15551234567')).toBe('exhausted');
  });
});
