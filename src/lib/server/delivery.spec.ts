import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, smsSpy } from '../../tests/support/providers';
import { makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { customer, message } from './db/schema';
import {
  deliver,
  heldBudget,
  recordLedger,
  scheduledLedger,
  sendBudget,
  signupBudget,
  type Leg,
  type Ledger,
  type SmsBudget
} from './delivery';

/**
 * The provider outcome matrix, once, at `deliver`'s interface. The callers'
 * specs cover selection and lifecycle; what an answer from Resend or Twilio
 * means for the ledger, the opt-out cache and the SMS spend is decided here.
 */

const EMAIL = { subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
const TEXT = { body: 'Hi' };

async function scene(over: { phone?: string } = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(
    {},
    { smsConsentAt: new Date(), ...over }
  );
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  const base = {
    kind: 'reminder',
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id,
    offerId: off.id
  } as const;
  return {
    rest,
    cust,
    scheduled: (channel: 'email' | 'sms') => scheduledLedger({ ...base, channel }),
    recorded: (channel: 'email' | 'sms') => recordLedger({ ...base, kind: 'initial', channel })
  };
}

type Scene = Awaited<ReturnType<typeof scene>>;

const emailLeg = (
  s: Scene,
  ledger: Ledger,
  over: { recheck?: () => Promise<boolean> } = {}
): Leg => ({
  channel: 'email',
  to: s.cust.email,
  render: () => EMAIL,
  ledger,
  ...over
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

async function rows() {
  const db = await testDb();
  return db.select().from(message);
}

/** The restaurant's SMS spend counter: what a billed text costs and a refund returns. */
async function spent(restaurantId: string): Promise<number> {
  const db = await testDb();
  const result = await db.execute<{ count: number }>(
    sql`select count from rate_limit where key = ${`sms:rest:${restaurantId}`}`
  );
  return Number(result.rows[0]?.count ?? 0);
}

describe('deliver, by email', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('settles a send with its provider handle', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: true, id: 're_1' });

    const outcome = await deliver(emailLeg(s, s.scheduled('email')));

    expect(outcome).toEqual({ status: 'sent', providerId: 're_1' });
    const [row] = await rows();
    expect(row).toMatchObject({ status: 'sent', providerId: 're_1', recipient: s.cust.email });
    expect(row.sentAt).toBeInstanceOf(Date);
  });

  it('keeps a refusal on its merits as failed, for the admin', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, error: 'invalid address' });

    const outcome = await deliver(emailLeg(s, s.scheduled('email')));

    expect(outcome).toEqual({ status: 'failed', error: 'invalid address' });
    expect(await rows()).toMatchObject([{ status: 'failed', error: 'invalid address' }]);
  });

  it('gives the claim back when Resend declines on our limits', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    const outcome = await deliver(emailLeg(s, s.scheduled('email')));

    expect(outcome).toMatchObject({ status: 'unsent', reason: 'throttled' });
    // Still owed: the next pass claims it again.
    expect(await rows()).toEqual([]);
  });

  it('gives the claim back when Resend was never reached', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, skipped: true, error: 'Email is not configured' });

    expect(await deliver(emailLeg(s, s.scheduled('email')))).toMatchObject({
      status: 'unsent',
      reason: 'not-configured'
    });
    expect(await rows()).toEqual([]);
  });

  it('does nothing when another sender holds the leg', async () => {
    const s = await scene();
    await deliver(emailLeg(s, s.scheduled('email')));
    const { sendEmail } = await emailSpy();
    sendEmail.mockClear();

    expect(await deliver(emailLeg(s, s.scheduled('email')))).toEqual({ status: 'lost-claim' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('settles a claim the re-check refuses as skipped, without calling the provider', async () => {
    const s = await scene();
    const { sendEmail } = await emailSpy();

    const outcome = await deliver(
      emailLeg(s, s.scheduled('email'), { recheck: async () => false })
    );

    expect(outcome).toEqual({ status: 'skipped', reason: 'ineligible' });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rows()).toMatchObject([
      { status: 'skipped', error: 'offer state changed before send' }
    ]);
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

    const outcome = await deliver(smsLeg(s, s.scheduled('sms')));

    expect(outcome.status).toBe('sent');
    expect(sendSms).toHaveBeenCalledWith('+12125550142', TEXT);
    expect(await rows()).toMatchObject([{ status: 'sent', recipient: '+12125550142' }]);
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('caches a STOP and settles it skipped, never failed', async () => {
    const s = await scene();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'unsubscribed recipient', code: 21610 });

    const outcome = await deliver(smsLeg(s, s.scheduled('sms')));

    expect(outcome).toEqual({ status: 'skipped', reason: 'opted-out' });
    expect(await rows()).toMatchObject([
      { status: 'skipped', error: '21610: recipient opted out' }
    ]);
    const db = await testDb();
    const [guest] = await db.select().from(customer).where(eq(customer.id, s.cust.id));
    expect(guest.smsOptedOutAt).toBeInstanceOf(Date);
    // Billed: Twilio took the call.
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('keeps a billed failure, with Twilio’s code, and spends the budget', async () => {
    const s = await scene();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'not a valid number', code: 21211 });

    expect(await deliver(smsLeg(s, s.scheduled('sms')))).toEqual({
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

    expect(await deliver(smsLeg(s, s.scheduled('sms')))).toMatchObject({
      status: 'unsent',
      reason: 'throttled'
    });
    expect(await rows()).toEqual([]);
    expect(await spent(s.rest.id)).toBe(0);
  });

  it('settles an undialable number skipped, spending no budget', async () => {
    const s = await scene({ phone: '555' });
    const { sendSms } = await smsSpy();

    expect(await deliver(smsLeg(s, s.scheduled('sms')))).toEqual({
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
    const refused: SmsBudget = { take: async () => 'exhausted', refund: async () => {} };

    expect(await deliver(smsLeg(s, s.scheduled('sms'), { budget: refused }))).toEqual({
      status: 'no-budget',
      reason: 'exhausted'
    });
    expect(await rows()).toEqual([]);
  });

  it('refunds the budget when another sender holds the leg', async () => {
    const s = await scene();
    await deliver(smsLeg(s, s.scheduled('sms')));
    expect(await spent(s.rest.id)).toBe(1);

    expect(await deliver(smsLeg(s, s.scheduled('sms')))).toEqual({ status: 'lost-claim' });
    expect(await spent(s.rest.id)).toBe(1);
  });

  it('refunds the budget when the re-check refuses', async () => {
    const s = await scene();

    await deliver(smsLeg(s, s.scheduled('sms'), { recheck: async () => false }));

    expect(await spent(s.rest.id)).toBe(0);
  });

  it('refunds a budget the caller took, when nothing was billed', async () => {
    const s = await scene();
    const budget = sendBudget(s.rest.id);
    expect(await budget.take('+12125550100')).toBe(true);
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, error: 'SMS is not configured', skipped: true });

    await deliver(smsLeg(s, s.scheduled('sms'), { budget: heldBudget(budget) }));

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
    const refused: SmsBudget = { take: async () => 'exhausted', refund: async () => {} };

    await deliver(smsLeg(s, s.recorded('sms'), { budget: refused }));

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

  it('charges the signup’s abuse caps before the spend', async () => {
    const s = await scene();
    const budget = signupBudget('203.0.113.7', s.rest.id);
    for (let i = 0; i < 3; i++) expect(await budget.take(s.cust.phone)).toBe(true);
    expect(await budget.take(s.cust.phone)).toBe('abuse');
  });
});
