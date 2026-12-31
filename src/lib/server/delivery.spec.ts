import { eq, sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { TEXT_LIMIT } from '#lib/sms.js';
import { DAY_MS } from '#lib/wall-clock.js';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
  makeRun,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { customer, message, type Channel, type MessageKind } from './db/schema.ts';
import { deliver, sendAgain, sweepStaleClaims, SMS_DAILY_CAP, type Leg } from './delivery.ts';

// One message to one guest at `deliver`'s interface: what each provider answer means for the
// ledger row, the opt-out cache and the daily text caps.

const ORIGIN = 'https://regulars.example';
const COMPOSED = {
  email: () => ({ subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' }),
  sms: () => 'Hi',
};

async function scene(values: { phone?: string; isDemo?: boolean } = {}) {
  const restaurant = await makeRestaurant({ isDemo: values.isDemo ?? false });
  const welcome = await makeCampaign(restaurant);
  const guest = await makeCustomer(restaurant, {
    smsConsentAt: new Date(),
    ...(values.phone ? { phone: values.phone } : {}),
  });
  const issued = await makeOffer(guest, welcome);
  await makeOfferItems(issued, [{ description: 'A free dessert', promoCode: 'SWEET' }]);
  const leg = (channel: Channel = 'email', kind: MessageKind = 'reminder'): Leg => ({
    channel,
    kind,
    restaurant,
    customer: guest,
    campaignId: welcome.id,
    offerId: issued.id,
    message: COMPOSED,
  });
  /** A ledger row about the offer: a failed reminder by email unless told otherwise. */
  const ledgerRow = (values: Parameters<typeof makeMessage>[2] = {}) =>
    makeMessage(guest, welcome, {
      offerId: issued.id,
      kind: 'reminder',
      status: 'failed',
      ...values,
    });
  return { restaurant, guest, issued, leg, ledgerRow };
}

const rows = (offerId: string) => db().select().from(message).where(eq(message.offerId, offerId));

async function spend(key: string, count: number) {
  await db().execute(
    sql`insert into rate_limit (key, window_start, count) values (${key}, now(), ${count})
      on conflict (key) do update set count = excluded.count`,
  );
}

describe('deliver', () => {
  test('commits a pending claim before the call, then settles it sent with the handle', async ({
    email,
  }) => {
    const s = await scene();
    let during: string | undefined;
    email.sendEmail.mockImplementationOnce(async () => {
      during = (await rows(s.issued.id))[0]?.status;
      return { status: 'sent', id: 're_1' };
    });

    const outcome = await deliver(s.leg());

    expect(during).toBe('pending');
    const [row] = await rows(s.issued.id);
    expect(outcome.status).toBe('sent');
    expect(row).toMatchObject({ status: 'sent', providerId: 're_1', recipient: s.guest.email });
    // Resend sends a repeated key once, and the webhook finds the row by its tag.
    expect(email.sendEmail.mock.calls[0][0]).toMatchObject({
      to: s.guest.email,
      idempotencyKey: `message/${row.id}`,
      tags: [{ name: 'message_id', value: row.id }],
    });
  });

  test('lets one of two concurrent claims send, and a row in any status blocks the next', async ({
    email,
  }) => {
    const s = await scene();
    email.sendEmail.mockResolvedValueOnce({ status: 'failed', error: 'bounced' });

    const outcomes = await Promise.all([deliver(s.leg()), deliver(s.leg())]);

    expect(outcomes.map((o) => o.status).sort()).toEqual(['claimed-elsewhere', 'failed']);
    expect(await deliver(s.leg())).toEqual({ status: 'claimed-elsewhere' });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    // Another kind or channel is its own claim.
    expect((await deliver(s.leg('email', 'review-request'))).status).toBe('sent');
    expect((await deliver(s.leg('sms'))).status).toBe('sent');
  });

  test.for([
    ['declines on our limits', { status: 'throttled', error: 'Too many' }, 'throttled'],
    ['is not configured', { status: 'unconfigured' }, 'unconfigured'],
  ] as const)('releases the claim when the provider %s', async ([, answer, reason], { email }) => {
    const s = await scene();
    email.sendEmail.mockResolvedValueOnce(answer);

    expect(await deliver(s.leg())).toEqual({ status: 'unsent', reason });
    // Still owed: the next pass claims it again.
    expect(await rows(s.issued.id)).toEqual([]);
  });

  test('settles an ambiguous failure failed, with the error bounded', async ({ sms }) => {
    const s = await scene();
    sms.sendSms.mockResolvedValueOnce({ status: 'failed', error: 'x'.repeat(400) });

    expect((await deliver(s.leg('sms'))).status).toBe('failed');
    const [row] = await rows(s.issued.id);
    expect(row.status).toBe('failed');
    expect(row.error).toHaveLength(200);
  });

  test('settles a claim the re-check refuses skipped, without calling the provider', async ({
    email,
  }) => {
    const s = await scene();
    const outcome = await deliver({ ...s.leg(), recheck: async () => 'skip' });

    expect(outcome).toMatchObject({ status: 'skipped', reason: 'ineligible' });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('records a STOP from Twilio on the guest and settles the text skipped', async ({ sms }) => {
    const s = await scene();
    sms.sendSms.mockResolvedValueOnce({ status: 'opted-out', error: 'unsubscribed' });

    expect(await deliver(s.leg('sms'))).toMatchObject({ status: 'skipped', reason: 'opted-out' });
    expect(await rows(s.issued.id)).toMatchObject([
      { status: 'skipped', error: '21610: recipient opted out' },
    ]);
    const [guest] = await db().select().from(customer).where(eq(customer.id, s.guest.id));
    expect(guest.smsOptedOutAt).toBeInstanceOf(Date);
  });

  test('dials E.164 and settles a number it cannot or may not text skipped, without a call', async ({
    sms,
  }) => {
    const typed = await scene({ phone: '(212) 555-0142' });
    await deliver(typed.leg('sms'));
    expect(sms.sendSms).toHaveBeenCalledWith('+12125550142', 'Hi');

    const bad = await scene({ phone: '555' });
    expect(await deliver(bad.leg('sms'))).toMatchObject({
      status: 'skipped',
      reason: 'undialable',
    });
    // A number outside SMS_COUNTRY_CODES, whenever the guest joined.
    const abroad = await scene({ phone: '+442079460958' });
    expect(await deliver(abroad.leg('sms'))).toMatchObject({
      status: 'skipped',
      reason: 'undialable',
    });
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
    expect(await rows(bad.issued.id)).toMatchObject([{ status: 'skipped', recipient: '555' }]);
  });

  test('records the welcome after the send, every time the guest signs up', async ({ email }) => {
    const s = await scene();
    await deliver(s.leg('email', 'welcome'));
    await deliver(s.leg('email', 'welcome'));

    expect(email.sendEmail).toHaveBeenCalledTimes(2);
    const recorded = await rows(s.issued.id);
    expect(recorded).toMatchObject([
      { kind: 'welcome', status: 'sent' },
      { kind: 'welcome', status: 'sent' },
    ]);
    expect(email.sendEmail.mock.calls[0][0].idempotencyKey).toBe(`message/${recorded[0].id}`);
  });
});

describe('the daily text caps', () => {
  test('hold each restaurant to its own day, and release a claimed text they refuse', async ({
    sms,
  }) => {
    const s = await scene();
    await spend(`sms:day:${s.restaurant.id}`, SMS_DAILY_CAP.restaurant);

    expect(await deliver(s.leg('sms'))).toEqual({ status: 'unsent', reason: 'capped' });
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await rows(s.issued.id)).toEqual([]);

    const other = await scene();
    expect((await deliver(other.leg('sms'))).status).toBe('sent');
  });

  test('hold the demo to a tighter day, and everyone to the global one', async ({ sms }) => {
    const demo = await scene({ isDemo: true });
    await spend(`sms:day:${demo.restaurant.id}`, SMS_DAILY_CAP.demo);
    expect((await deliver(demo.leg('sms'))).status).toBe('unsent');

    const real = await scene();
    await spend(`sms:day:${real.restaurant.id}`, SMS_DAILY_CAP.demo);
    expect((await deliver(real.leg('sms'))).status).toBe('sent');

    await spend('sms:day:all', SMS_DAILY_CAP.global);
    expect((await deliver(real.leg('sms', 'review-request'))).status).toBe('unsent');
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
  });

  test('record a welcome text they refuse as failed: there is no owed state to return to', async ({
    sms,
  }) => {
    const s = await scene();
    await spend('sms:day:all', SMS_DAILY_CAP.global);

    expect((await deliver(s.leg('sms', 'welcome'))).status).toBe('failed');
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await rows(s.issued.id)).toMatchObject([{ kind: 'welcome', status: 'failed' }]);
  });
});

test('a guest gets at most the texts promised in any 30 days, sent and in flight, email aside', async ({
  sms,
}) => {
  const s = await scene();
  const text = (values: Parameters<typeof makeMessage>[2] = {}) =>
    makeMessage(s.guest, { id: s.leg().campaignId }, { channel: 'sms', ...values });
  await text({ createdAt: new Date(Date.now() - (TEXT_LIMIT.days + 1) * DAY_MS) });
  await text({ status: 'failed' });
  await text({ status: 'pending' });
  for (let i = 0; i < TEXT_LIMIT.texts - 2; i++) await text();

  expect((await deliver(s.leg('sms'))).status).toBe('sent');
  expect(await deliver(s.leg('sms', 'review-request'))).toEqual({
    status: 'skipped',
    reason: 'text-limit',
  });
  expect(sms.sendSms).toHaveBeenCalledTimes(1);
  // The claim was given back: still owed once there is room.
  expect(await rows(s.issued.id)).toHaveLength(1);
  // A run's is settled instead, so the run can close.
  const run = await makeRun({ id: s.leg().campaignId });
  await deliver({ ...s.leg('sms', 'birthday'), runId: run.id });
  expect((await rows(s.issued.id)).map((m) => m.status).sort()).toEqual(['sent', 'skipped']);
  expect((await deliver(s.leg('email', 'review-request'))).status).toBe('sent');
});

describe('sendAgain', () => {
  test('sends a failed row again as the same row, and two clicks make one send', async ({
    email,
  }) => {
    const s = await scene();
    const failed = await s.ledgerRow({ error: 'bounced' });

    const outcomes = await Promise.all([
      sendAgain(s.restaurant.id, failed.id, ORIGIN),
      sendAgain(s.restaurant.id, failed.id, ORIGIN),
    ]);

    expect(outcomes.map((o) => o.status).sort()).toEqual(['claimed-elsewhere', 'sent']);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail.mock.calls[0][0].text).toContain('A free dessert');
    expect(await rows(s.issued.id)).toMatchObject([{ id: failed.id, status: 'sent', error: null }]);
  });

  test('an old row being sent again is a fresh claim the sweep leaves alone', async ({ email }) => {
    const s = await scene();
    const failed = await s.ledgerRow({ createdAt: new Date(Date.now() - 60 * 60_000) });
    let swept = -1;
    email.sendEmail.mockImplementationOnce(async () => {
      swept = await sweepStaleClaims();
      return { status: 'sent', id: 're_again' };
    });

    expect(await sendAgain(s.restaurant.id, failed.id, ORIGIN)).toMatchObject({ status: 'sent' });
    expect(swept).toBe(0);
  });

  test('sends a welcome again only from its oldest failed row, and never once one went out', async ({
    email,
  }) => {
    const s = await scene();
    const welcome = (minutesAgo: number) =>
      s.ledgerRow({ kind: 'welcome', createdAt: new Date(Date.now() - minutesAgo * 60_000) });
    const first = await welcome(30);
    const second = await welcome(20);

    expect(await sendAgain(s.restaurant.id, second.id, ORIGIN)).toMatchObject({
      status: 'skipped',
    });
    expect(await sendAgain(s.restaurant.id, first.id, ORIGIN)).toMatchObject({ status: 'sent' });
    // A later signup's welcome failed too, after this one went out.
    const third = await welcome(10);
    expect(await sendAgain(s.restaurant.id, third.id, ORIGIN)).toMatchObject({
      status: 'skipped',
    });

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect((await rows(s.issued.id)).map((r) => r.status).sort()).toEqual([
      'sent',
      'skipped',
      'skipped',
    ]);
  });

  test.for([
    ['the guest has opted out', 'opted-out'],
    ['the restaurant is paused', 'paused'],
    ['the campaign was switched off', 'stopped'],
    ['the guest has used the offer', 'offer-used'],
    ['it belongs to another restaurant', 'not-found'],
  ] as const)('refuses when %s', async ([, reason], { email }) => {
    const s = await scene();
    const failed = await s.ledgerRow();
    let restaurantId = s.restaurant.id;
    if (reason === 'opted-out') {
      await db().update(customer).set({ emailOptedOutAt: new Date() });
    } else if (reason === 'paused') {
      await db().execute(sql`update restaurant set paused_at = now()`);
    } else if (reason === 'stopped') {
      await db().execute(sql`update campaign set status = 'draft'`);
    } else if (reason === 'offer-used') {
      await db().execute(sql`update offer set clicked_at = now()`);
    } else {
      restaurantId = (await makeRestaurant()).id;
    }

    expect(await sendAgain(restaurantId, failed.id, ORIGIN)).toEqual({ status: 'refused', reason });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

test('sweepStaleClaims fails pending rows older than the cutoff and leaves fresh ones', async ({
  db: _db,
}) => {
  const s = await scene();
  const old = new Date(Date.now() - 20 * 60_000);
  const stale = await s.ledgerRow({ status: 'pending', createdAt: old });
  const fresh = await s.ledgerRow({ kind: 'review-request', status: 'pending' });

  expect(await sweepStaleClaims()).toBe(1);
  const after = await rows(s.issued.id);
  expect(after.find((r) => r.id === stale.id)?.status).toBe('failed');
  expect(after.find((r) => r.id === fresh.id)?.status).toBe('pending');
});
