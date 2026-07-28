import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo } from '../../tests/support/providers';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { message, offer } from './db/schema';
import { runSequence } from './sequence';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);

const ORIGIN = 'https://test.local';
const NOW = new Date('2026-07-22T12:00:00Z');
const HOURS = 3_600_000;
const DAYS = 86_400_000;

/** An offer issued `daysAgo` days before NOW, unredeemed unless told otherwise. */
async function offerAged(
  daysAgo: number,
  over: Parameters<typeof makeOffer>[1] = {},
  restOver: Parameters<typeof makeRestaurant>[0] = {},
  custOver: Parameters<typeof makeCustomer>[1] = {}
) {
  const rest = await makeRestaurant(restOver);
  const { campaign: welcome } = await makeWelcome(rest.id);
  const cust = await makeCustomer(rest.id, custOver);
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
    {
      issuedAt: new Date(NOW.getTime() - daysAgo * DAYS),
      expiresAt: new Date(NOW.getTime() + 10 * DAYS),
      ...over
    }
  );
  return { rest, welcome, cust, off };
}

describe('the reminder stage', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('sends four days after the offer was issued', async () => {
    const { cust } = await offerAged(4 + 1 / 24); // just past the four-day mark

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('does not send early', async () => {
    await offerAged(4 - 1 / 24);
    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
    expect(await sentTo()).toEqual([]);
  });

  it('gives up rather than sending a week late', async () => {
    // The window looks one day back as well as forward, so the first run after
    // an outage sends at most a day's worth instead of every unredeemed offer
    // ever issued. The cost is that anything older is skipped.
    await offerAged(5 + 1 / 24);
    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
  });

  it('leaves an offer alone once it has been redeemed or has expired', async () => {
    await offerAged(4.5, { redeemedAt: new Date(NOW.getTime() - 1 * DAYS) });
    await offerAged(4.5, { expiresAt: new Date(NOW.getTime() - 1 * HOURS) });

    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
  });

  it.each<[string, Parameters<typeof makeRestaurant>[0]]>([
    ['a demo restaurant', { isDemo: true }],
    ['a paused restaurant', { pausedAt: NOW }]
  ])('skips %s', async (_label, restOver) => {
    await offerAged(4.5, {}, restOver);
    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
  });

  it('skips a guest who opted out of email', async () => {
    await offerAged(4.5, {}, {}, { emailOptedOutAt: NOW });
    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
  });
});

describe('the review-request stage', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('sends the day after the offer was redeemed', async () => {
    const { cust } = await offerAged(6, {
      redeemedAt: new Date(NOW.getTime() - (1 * DAYS + 1 * HOURS))
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('does not send the same day', async () => {
    await offerAged(6, { redeemedAt: new Date(NOW.getTime() - 23 * HOURS) });
    const { reviewRequests } = await runSequence(ORIGIN, NOW);
    expect(reviewRequests.due).toBe(0);
  });

  it('gives up once the visit is old news', async () => {
    await offerAged(6, { redeemedAt: new Date(NOW.getTime() - (2 * DAYS + 1 * HOURS)) });
    const { reviewRequests } = await runSequence(ORIGIN, NOW);
    expect(reviewRequests.due).toBe(0);
  });

  it('skips a restaurant with no review link, which is not an error', async () => {
    await offerAged(6, { redeemedAt: new Date(NOW.getTime() - 1.5 * DAYS) }, {
      googleReviewUrl: null
    });
    const { reviewRequests } = await runSequence(ORIGIN, NOW);
    expect(reviewRequests.due).toBe(0);
  });
});

describe('claiming', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails nobody twice when the run repeats', async () => {
    // The whole point of claiming before sending: an overlap, a retry or a
    // replay must not reach the guest again.
    await offerAged(4.5);

    const first = await runSequence(ORIGIN, NOW);
    const second = await runSequence(ORIGIN, NOW);

    expect(first.reminders.sent).toBe(1);
    expect(second.reminders.due).toBe(0);
    expect(await sentTo()).toHaveLength(1);
  });

  it('does not retry a stage that failed on its merits', async () => {
    // A failed row blocks the claim forever, so a bad address is not mailed
    // hourly until the offer expires. Retrying is an admin decision.
    await offerAged(4.5);
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, error: 'invalid recipient' });

    const first = await runSequence(ORIGIN, NOW);
    expect(first.reminders.failed).toBe(1);

    sendEmail.mockResolvedValue({ ok: true, id: 're_ok' });
    const second = await runSequence(ORIGIN, NOW);
    expect(second.reminders.due).toBe(0);
  });

  it('settles a stage as skipped when the offer changes under it mid-batch', async () => {
    // The batch is selected once and worked one row at a time, with a pause
    // between sends. A guest who redeems in that gap must not then be told
    // their gift is still waiting — and the row stays as the record that the
    // stage was considered and consciously dropped.
    //
    // The batch is ordered oldest-first, so the 4.6-day-old offer is sent
    // first and the 4.4-day-old one is still queued behind it. That is the one
    // whose guest walks in.
    const earlier = await offerAged(4.6);
    const queued = await offerAged(4.4);

    const db = await testDb();
    const { sendEmail } = await emailSpy();
    sendEmail.mockImplementation(async () => {
      await db.update(offer).set({ redeemedAt: NOW }).where(eq(offer.id, queued.off.id));
      return { ok: true, id: 're_first' };
    });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders.due).toBe(2);
    expect(reminders.sent).toBe(1);
    expect(reminders.skipped).toBe(1);
    expect(await sentTo()).toEqual([earlier.cust.email]);

    const [dropped] = await db.select().from(message).where(eq(message.offerId, queued.off.id));
    expect(dropped.status).toBe('skipped');
    expect(dropped.error).toBe('offer state changed before send');
  });

  it('records what the provider said when a send fails', async () => {
    const { off } = await offerAged(4.5);
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, error: 'mailbox full' });

    await runSequence(ORIGIN, NOW);

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.offerId, off.id));
    expect(row.status).toBe('failed');
    expect(row.error).toBe('mailbox full');
    expect(row.sentAt).toBeNull();
  });

  it('records the provider handle on a send that lands', async () => {
    const { off } = await offerAged(4.5);
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: true, id: 're_landed' });

    await runSequence(ORIGIN, NOW);

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.offerId, off.id));
    expect(row.status).toBe('sent');
    expect(row.providerId).toBe('re_landed');
    expect(row.sentAt).toBeInstanceOf(Date);
  });
});
