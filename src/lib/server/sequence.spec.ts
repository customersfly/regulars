import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { STAGE_TIMING } from '#lib/stages.js';
import { DAY_MS as DAY, HOUR_MS as HOUR } from '#lib/wall-clock.js';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { customer, message, offer, restaurant, type Restaurant } from './db/schema.ts';
import { SMS_DAILY_CAP } from './delivery.ts';
import { addPartner } from './partners.ts';
import { runFollowUps } from './sequence.ts';
import { STAGE_BATCH } from './stages.ts';

// The hourly follow-ups: each stage's window, what blocks it, who is never sent one, and the
// run's deadline. What a provider's answer means is delivery.spec's.

// Noon in New York, the default zone below: inside the invite's hours there.
const NOW = new Date('2026-07-22T16:00:00Z');
const ORIGIN = 'https://regulars.example';
const at = (ms: number) => new Date(NOW.getTime() - ms);
const run = (now = NOW, deadline = Date.now() + 60_000) =>
  runFollowUps({ now, origin: ORIGIN, deadline });
const consented = { smsConsentAt: new Date() };

/** A restaurant with a welcome (texts on for every stage) and, unless told, a live programme. */
async function scene(
  values: Partial<Restaurant> = {},
  programme: { status?: 'active' | 'draft' } | null = {},
) {
  const r = await makeRestaurant({
    timezone: 'America/New_York',
    googleReviewUrl: 'https://g.page/r/review',
    ...values,
  });
  const welcome = await makeCampaign(r, { reminderChannels: 'both', reviewChannels: 'both' });
  const referral = programme
    ? await makeCampaign(r, { type: 'referral', channels: 'both', status: 'active', ...programme })
    : null;
  if (referral) await makeTemplate(r, { campaignId: referral.id, description: '$5 off $15' });
  /** A guest holding a welcome offer with `stamps`. */
  const guest = async (
    stamps: Partial<typeof offer.$inferInsert>,
    values: Parameters<typeof makeCustomer>[1] = {},
  ) => {
    const g = await makeCustomer(r, values);
    const o = await makeOffer(g, welcome, stamps);
    await makeOfferItems(o, [{ description: 'A free tiramisu', promoCode: 'TIRAMISU' }]);
    return { g, o };
  };
  return { r, welcome, referral, guest };
}

const kinds = async (offerId: string) =>
  (await db().select().from(message).where(eq(message.offerId, offerId)))
    .map((m) => `${m.kind}:${m.channel}:${m.status}`)
    .sort();

describe('the reminder', () => {
  test.for([
    ['waits until four days after issue', 4 * DAY - HOUR, 1],
    ['is due just past four days', 4 * DAY + HOUR, 2],
    ['is still due six and a half days after', 6.5 * DAY, 2],
    ['has aged out just past seven days', 7 * DAY + HOUR, 1],
  ] as const)('%s', async ([, age, sends], { email }) => {
    const s = await scene();
    await s.guest({ issuedAt: at(age) });
    // A guest four and a half days in, so every case shows the run did send.
    await s.guest({ issuedAt: at(4.5 * DAY) });

    await run();

    expect(email.sendEmail).toHaveBeenCalledTimes(sends);
  });

  test('goes on email and text, each its own claim, and never once the gift is used', async ({
    email,
    sms,
  }) => {
    const s = await scene({}, null);
    const { g, o } = await s.guest({ issuedAt: at(4.5 * DAY) }, consented);
    const used = await s.guest({ issuedAt: at(4.5 * DAY), clickedAt: at(2 * HOUR) });

    expect(await run()).toMatchObject({ sent: 2, failed: 0 });

    expect(email.sendEmail.mock.calls[0][0]).toMatchObject({ to: g.email });
    expect(email.sendEmail.mock.calls[0][0].text).toContain('A free tiramisu');
    expect(sms.sendSms.mock.calls[0][1]).toContain('TIRAMISU');
    expect(await kinds(o.id)).toEqual(['reminder:email:sent', 'reminder:sms:sent']);
    expect(await kinds(used.o.id)).toEqual([]);
  });

  test('treats a row in any status as a claim, and comes back for a text whose email went', async ({
    email,
    sms,
  }) => {
    const s = await scene();
    const failed = await s.guest({ issuedAt: at(4.5 * DAY) });
    await makeMessage(failed.g, s.welcome, {
      offerId: failed.o.id,
      kind: 'reminder',
      status: 'failed',
    });
    const half = await s.guest({ issuedAt: at(4.5 * DAY) }, consented);
    await makeMessage(half.g, s.welcome, { offerId: half.o.id, kind: 'reminder' });

    await run();

    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(sms.sendSms.mock.calls.map(([to]) => to)).toEqual([half.g.phone]);
  });

  test('settles a leg skipped when the gift is used between the select and the send', async ({
    email,
    sms,
  }) => {
    const s = await scene();
    const { o } = await s.guest({ issuedAt: at(4.5 * DAY) }, consented);
    email.sendEmail.mockImplementationOnce(async () => {
      await db().update(offer).set({ redeemedAt: new Date() }).where(eq(offer.id, o.id));
      return { status: 'sent', id: 're_1' };
    });

    await run();

    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await kinds(o.id)).toEqual(['reminder:email:sent', 'reminder:sms:skipped']);
  });

  test('gives a claim back when the restaurant is paused before the send, and sends on resume', async ({
    email,
    sms,
  }) => {
    const s = await scene();
    const { o } = await s.guest({ issuedAt: at(4.5 * DAY) }, consented);
    email.sendEmail.mockImplementationOnce(async () => {
      await db().update(restaurant).set({ pausedAt: new Date() }).where(eq(restaurant.id, s.r.id));
      return { status: 'sent', id: 're_1' };
    });

    expect(await run()).toMatchObject({ sent: 1, unsent: 1, skipped: 0 });
    expect(await kinds(o.id)).toEqual(['reminder:email:sent']);

    await db().update(restaurant).set({ pausedAt: null }).where(eq(restaurant.id, s.r.id));
    await run();
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
    expect(await kinds(o.id)).toEqual(['reminder:email:sent', 'reminder:sms:sent']);
  });
});

describe('the review request', () => {
  test.for([
    ['waits a day after the guest used their link', { clickedAt: at(2 * HOUR) }, 0],
    ['asks a day after a click', { clickedAt: at(DAY + HOUR) }, 1],
    ['asks a day after an in-store redemption just the same', { redeemedAt: at(DAY + HOUR) }, 1],
    ['has aged out three days after the visit', { clickedAt: at(3 * DAY + HOUR) }, 0],
  ] as const)('%s', async ([, used, sent], { email }) => {
    // No programme, so the early row is not owed an invite instead.
    const s = await scene({}, null);
    await s.guest({ issuedAt: at(6 * DAY), ...used });

    await run();

    expect(email.sendEmail).toHaveBeenCalledTimes(sent);
  });

  test('skips a restaurant with no review link', async ({ email }) => {
    const s = await scene({ googleReviewUrl: null }, null);
    await s.guest({ issuedAt: at(6 * DAY), clickedAt: at(1.5 * DAY) });

    expect(await run()).toMatchObject({ due: 0, errors: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('the referral invite', () => {
  it('closes exactly where the review request opens, so no run owes a guest both', () => {
    expect(STAGE_TIMING['referral-invite'].closes).toBe(STAGE_TIMING['review-request'].opens);
  });

  test('invites an hour after use under the programme, about the welcome offer', async ({
    email,
    sms,
  }) => {
    const s = await scene();
    const { g, o } = await s.guest({ issuedAt: at(DAY), clickedAt: at(2 * HOUR) }, consented);

    await run();

    const [mail] = email.sendEmail.mock.calls[0];
    expect(mail.text).toContain(`${ORIGIN}/r/${g.referralCode}`);
    expect(mail.text).toContain('$5 off $15');
    expect(sms.sendSms.mock.calls[0][1]).toContain(`${ORIGIN}/r/${g.referralCode}`);
    const rows = await db().select().from(message).where(eq(message.offerId, o.id));
    expect(rows.map((m) => [m.kind, m.campaignId])).toEqual([
      ['referral-invite', s.referral!.id],
      ['referral-invite', s.referral!.id],
    ]);
  });

  test.for([
    // 9:30pm in New York, an hour and a half after the visit: held for the morning.
    ['holds it after 9pm restaurant time', 'America/New_York', '2026-07-23T01:30:00Z', 0],
    ['sends it from 9am', 'America/New_York', '2026-07-23T13:07:00Z', 1],
    // 1:30pm in New York is 2:30am in Tokyo: daytime is the restaurant's own.
    ['judges daytime by the restaurant’s clock', 'Asia/Tokyo', '2026-07-23T17:30:00Z', 0],
  ] as const)('%s', async ([, timezone, now, sent], { email }) => {
    const s = await scene({ timezone, googleReviewUrl: null });
    // Used at 8pm New York time the evening before the first `now`.
    await s.guest({ issuedAt: at(DAY), clickedAt: new Date('2026-07-23T00:00:00Z') });

    await run(new Date(now));

    expect(email.sendEmail).toHaveBeenCalledTimes(sent);
  });

  test.for([
    ['joined through a partner code', { status: 'active' as const }, true],
    ['is at a restaurant whose programme is off', { status: 'draft' as const }, false],
  ] as const)('invites nobody who %s', async ([, programme, partner], { email }) => {
    const s = await scene({ googleReviewUrl: null }, programme);
    const added = partner ? await addPartner(s.r.id, { name: 'The bakery', key: 'bakery' }) : null;
    const via = added && 'partner' in added ? added.partner.id : null;
    await s.guest({ issuedAt: at(DAY), clickedAt: at(2 * HOUR) }, { partnerId: via });

    expect(await run()).toMatchObject({ due: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('who gets no follow-ups', () => {
  test.for([
    ['a paused restaurant', { pausedAt: new Date() }],
    ['the demo', { isDemo: true }],
  ] as const)('%s', async ([, values], { email, sms }) => {
    const s = await scene(values);
    await s.guest({ issuedAt: at(4.5 * DAY) }, consented);
    await s.guest({ issuedAt: at(6 * DAY), clickedAt: at(1.5 * DAY) }, consented);
    await s.guest({ issuedAt: at(DAY), clickedAt: at(2 * HOUR) }, consented);

    expect(await run()).toMatchObject({ due: 0, sent: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(sms.sendSms).not.toHaveBeenCalled();
  });
});

test('mails the guests behind a full page of texts the day’s cap refused, in the same run', async ({
  email,
  sms,
}) => {
  const s = await scene({}, null);
  const guests = await db()
    .insert(customer)
    .values(
      Array.from({ length: STAGE_BATCH }, (_, n) => ({
        restaurantId: s.r.id,
        name: `Guest ${n}`,
        email: `capped-${n}@example.com`,
        phone: `+1212555${String(n).padStart(4, '0')}`,
        emailConsentAt: new Date(),
        smsConsentAt: new Date(),
        unsubscribeToken: `capped-${n}`,
      })),
    )
    .returning({ id: customer.id });
  const offers = await db()
    .insert(offer)
    .values(
      guests.map(({ id }) => ({
        token: id,
        restaurantId: s.r.id,
        customerId: id,
        campaignId: s.welcome.id,
        issuedAt: at(6 * DAY),
      })),
    )
    .returning({ id: offer.id, customerId: offer.customerId });
  // Their email went out on an earlier run, so each is owed the text alone.
  await db()
    .insert(message)
    .values(
      offers.map((o) => ({
        restaurantId: s.r.id,
        customerId: o.customerId,
        campaignId: s.welcome.id,
        offerId: o.id,
        channel: 'email' as const,
        kind: 'reminder' as const,
        recipient: 'guest@example.com',
        status: 'sent' as const,
      })),
    );
  await db().execute(
    sql`insert into rate_limit (key, window_start, count)
      values (${`sms:day:${s.r.id}`}, now(), ${SMS_DAILY_CAP.restaurant})`,
  );
  const elsewhere = await scene({}, null);
  const { g } = await elsewhere.guest({ issuedAt: at(5 * DAY) });

  expect(await run()).toMatchObject({ sent: 1, unsent: 1 });

  expect(email.sendEmail.mock.calls.map(([mail]) => mail.to)).toEqual([g.email]);
  expect(sms.sendSms).not.toHaveBeenCalled();
});

describe('the deadline', () => {
  test('claims nothing once it has passed, and the next run picks the guest up', async ({
    email,
  }) => {
    const s = await scene();
    const { o } = await s.guest({ issuedAt: at(4.5 * DAY) });

    expect(await run(NOW, Date.now() - 1)).toMatchObject({ sent: 0, stopped: 1 });
    expect(await kinds(o.id)).toEqual([]);

    expect(await run()).toMatchObject({ sent: 1, stopped: 0 });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('starts no send after it passes mid-run', async ({ email }) => {
    const s = await scene();
    await s.guest({ issuedAt: at(4.6 * DAY) });
    await s.guest({ issuedAt: at(4.5 * DAY) });
    const deadline = Date.now() + 60_000;
    const clock = vi.spyOn(Date, 'now');
    email.sendEmail.mockImplementationOnce(async () => {
      clock.mockReturnValue(deadline);
      return { status: 'sent', id: 're_1' };
    });
    try {
      expect(await run(NOW, deadline)).toMatchObject({ sent: 1, stopped: 1 });
    } finally {
      clock.mockRestore();
    }
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });
});
