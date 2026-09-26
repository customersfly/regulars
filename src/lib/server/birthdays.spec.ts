import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import { makeAutomation, makeCustomer, makeRestaurant } from '../../tests/support/seed';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerItem,
  offerTemplate
} from './db/schema';
import { runBirthdays } from './birthdays';

// A small ceiling passed in rather than `BIRTHDAY_BATCH`: any number proves it is honoured.
const BATCH = 6;

const ORIGIN = 'https://test.local';
// 14:00 UTC is 10:00 in New York (past the 9am send hour) and 06:00 in Los Angeles (not).
const NOW = new Date('2026-07-30T14:00:00Z');
const TODAY = { month: 7, day: 30 };

/** A restaurant with a birthday campaign, active unless told otherwise. */
async function birthdayRestaurant(
  over: Parameters<typeof makeRestaurant>[0] = {},
  status = 'active'
) {
  const rest = await makeRestaurant({ timezone: 'America/New_York', ...over });
  const { campaign: camp, template } = await makeAutomation(
    rest.id,
    'birthday',
    { name: 'Birthday offer', channels: 'email', status },
    [{ name: 'Birthday offer', description: 'A free dessert to celebrate your birthday' }]
  );
  return { rest, campaign: camp, template };
}

/** A guest whose birthday is today. */
function guestBornToday(restaurantId: string, over: Parameters<typeof makeCustomer>[1] = {}) {
  return makeCustomer(restaurantId, {
    birthdayMonth: TODAY.month,
    birthdayDay: TODAY.day,
    ...over
  });
}

describe('who gets a birthday offer', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('emails a guest whose birthday is today, once', async () => {
    const { rest } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    const summary = await runBirthdays(ORIGIN, NOW);

    expect(summary).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(await sentTo()).toEqual([guest.email]);
  });

  it('does not send again on a second tick the same day', async () => {
    // Only `run_key` stops a second run for the same date once the first finished.
    const { rest } = await birthdayRestaurant();
    await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);
    const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(second).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toHaveLength(1);
  });

  it('waits until 9am where the restaurant is', async () => {
    const { rest } = await birthdayRestaurant({ timezone: 'America/Los_Angeles' });
    await guestBornToday(rest.id);

    expect(await runBirthdays(ORIGIN, NOW)).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toEqual([]);

    // Five hours later it is 11:00 there.
    const later = await runBirthdays(ORIGIN, new Date('2026-07-30T19:00:00Z'));
    expect(later).toMatchObject({ due: 1, sent: 1 });
  });

  it('sends nothing while the campaign is switched off', async () => {
    const { rest } = await birthdayRestaurant({}, 'draft');
    await guestBornToday(rest.id);

    expect(await runBirthdays(ORIGIN, NOW)).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toEqual([]);
  });

  it('skips a guest who opted out of email', async () => {
    const { rest } = await birthdayRestaurant();
    await guestBornToday(rest.id, { emailOptedOutAt: new Date() });

    const summary = await runBirthdays(ORIGIN, NOW);

    // Still due, but nobody to mail.
    expect(summary).toMatchObject({ due: 1, sent: 0 });
    expect(await sentTo()).toEqual([]);
  });

  it('skips paused and demo restaurants', async () => {
    const paused = await birthdayRestaurant({ pausedAt: new Date() });
    await guestBornToday(paused.rest.id);
    const demo = await birthdayRestaurant({ isDemo: true });
    await guestBornToday(demo.rest.id);

    expect(await runBirthdays(ORIGIN, NOW)).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toEqual([]);
  });

  it('leaves guests whose birthday is another day alone', async () => {
    const { rest } = await birthdayRestaurant();
    await makeCustomer(rest.id, { birthdayMonth: 7, birthdayDay: 31 });
    await makeCustomer(rest.id, { birthdayMonth: null, birthdayDay: null });

    expect(await runBirthdays(ORIGIN, NOW)).toMatchObject({ due: 1, sent: 0 });
    expect(await sentTo()).toEqual([]);
  });

  it('issues a real offer against the run, not a bare email', async () => {
    const db = await testDb();
    const { rest, campaign: camp } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);

    const [issued] = await db.select().from(offer).where(eq(offer.customerId, guest.id));
    expect(issued.campaignId).toBe(camp.id);
    const gifts = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gifts).toHaveLength(1);
    expect(gifts[0].description).toBe('A free dessert to celebrate your birthday');
    // Keyed to the run, which is what stops next year's offer colliding with this one.
    expect(issued.runId).not.toBeNull();

    const [run] = await db.select().from(campaignRun).where(eq(campaignRun.id, issued.runId!));
    expect(run.runKey).toBe('2026-07-30');
    expect(run.status).toBe('done');
  });

  it('sends the first active offer of the set, as the owner’s page lists it', async () => {
    const db = await testDb();
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    await makeAutomation(rest.id, 'birthday', {}, [
      { description: 'Retired treat', retiredAt: new Date() },
      { description: 'First active treat' },
      { description: 'Later treat' }
    ]);
    const guest = await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);

    const [issued] = await db.select().from(offer).where(eq(offer.customerId, guest.id));
    const gifts = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gifts.map((g) => g.description)).toEqual(['First active treat']);
  });

  it('finishes a day a dead tick left half-done', async () => {
    // A run left `running` under today's key must be resumed, not treated as "today is taken".
    const db = await testDb();
    const { rest, campaign: camp } = await birthdayRestaurant();
    const reached = await guestBornToday(rest.id);
    const stranded = await guestBornToday(rest.id);

    // Today's run is open and one guest already has their claim.
    const [run] = await db
      .insert(campaignRun)
      .values({
        campaignId: camp.id,
        status: 'running',
        plannedRecipients: 2,
        runKey: '2026-07-30'
      })
      .returning();
    await db.insert(message).values({
      restaurantId: rest.id,
      customerId: reached.id,
      campaignId: camp.id,
      runId: run.id,
      channel: 'email',
      kind: 'initial',
      recipient: reached.email,
      status: 'sent'
    });

    const summary = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(summary).toMatchObject({ sent: 1 });
    expect(await sentTo()).toEqual([stranded.email]);

    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
    expect(after.status).toBe('done');
  });

  it('gives the claim back when the provider rate-limits, and mails them next tick', async () => {
    // Settled as `failed`, the claim index would be satisfied for good.
    const db = await testDb();
    const { sendEmail } = await emailSpy();
    const { rest } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    sendEmail.mockResolvedValueOnce({ ok: false, error: 'Too many requests', rateLimited: true });
    const first = await runBirthdays(ORIGIN, NOW);

    expect(first).toMatchObject({ sent: 0, failed: 0, stopped: true });
    expect(await db.select().from(message)).toHaveLength(0);

    const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(second).toMatchObject({ sent: 1 });
    expect(await sentTo()).toEqual([guest.email, guest.email]);
  });

  it('stops at the batch ceiling and carries on next tick', async () => {
    // Pacing collapsed to zero. Not fake timers: PGlite resolves on real timers
    // and freezing the clock deadlocks it.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest } = await birthdayRestaurant();
      for (let i = 0; i < BATCH + 3; i++) await guestBornToday(rest.id);

      const first = await runBirthdays(ORIGIN, NOW, { batchUnits: BATCH });
      expect(first).toMatchObject({ sent: BATCH, stopped: true });

      const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'), {
        batchUnits: BATCH
      });
      expect(second).toMatchObject({ sent: 3, stopped: false });
      expect(new Set(await sentTo()).size).toBe(BATCH + 3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let an overlapping tick close a run still being sent', async () => {
    // The overlapping tick finds every guest claimed and sends nothing; it must
    // not mark the day done while the first is still mid-list.
    const db = await testDb();
    const { rest, campaign: camp } = await birthdayRestaurant();
    for (let i = 0; i < 4; i++) await guestBornToday(rest.id);

    const { sendEmail } = await emailSpy();
    let statusDuring: string | undefined;
    let calls = 0;
    sendEmail.mockImplementation(async () => {
      if (++calls === 1) {
        await runBirthdays(ORIGIN, NOW);
        const [run] = await db
          .select()
          .from(campaignRun)
          .where(eq(campaignRun.campaignId, camp.id));
        statusDuring = run.status;
      }
      return { ok: true, id: `re_${calls}` };
    });

    await runBirthdays(ORIGIN, NOW);

    expect(statusDuring).toBe('running');
    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.campaignId, camp.id));
    expect(after.status).toBe('done');
    expect(await sentTo()).toHaveLength(4);
  });

  it('does not re-touch a guest it already reached when the run resumes', async () => {
    const db = await testDb();
    const { rest, campaign: camp } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);
    await db.update(offer).set({ clickedAt: new Date() }).where(eq(offer.customerId, guest.id));
    // Reopen the run, as a tick cut off mid-send would have left it.
    await db
      .update(campaignRun)
      .set({ status: 'running' })
      .where(eq(campaignRun.campaignId, camp.id));

    const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(second).toMatchObject({ sent: 0, errors: 0 });
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
    expect(await sentTo()).toHaveLength(1);
  });

  it('holds the batch ceiling when nothing actually sends', async () => {
    // The ceiling bounds subrequests, and a recipient costs the same whether
    // the send succeeds or throws; budgeting by `sent + failed` charged nothing.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      for (let r = 0; r < 3; r++) {
        const { rest } = await birthdayRestaurant();
        for (let i = 0; i < BATCH; i++) await guestBornToday(rest.id);
      }

      const { sendEmail } = await emailSpy();
      // Throws rather than returning `{ok: false}`: neither `sent` nor `failed` counts it.
      sendEmail.mockRejectedValue(new Error('socket hang up'));

      const summary = await runBirthdays(ORIGIN, NOW, { batchUnits: BATCH });

      expect(sendEmail.mock.calls.length).toBeLessThanOrEqual(BATCH);
      expect(summary.stopped).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('gives one offer a year even if the birthday moves', async () => {
    // Written directly: the signup form is fill-once, so this is an admin edit.
    const db = await testDb();
    const { rest } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);
    await db.update(customer).set({ birthdayDay: 31 }).where(eq(customer.id, guest.id));
    const second = await runBirthdays(ORIGIN, new Date('2026-07-31T14:00:00Z'));

    expect(second).toMatchObject({ sent: 0 });
    expect(await sentTo()).toHaveLength(1);
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
  });

  it('comes back the following year', async () => {
    // 2027 must not be excluded by 2026's send.
    const { rest } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);
    const nextYear = await runBirthdays(ORIGIN, new Date('2027-07-30T14:00:00Z'));

    expect(nextYear).toMatchObject({ sent: 1 });
    expect(await sentTo()).toEqual([guest.email, guest.email]);
  });

  it('reaches Feb 29 birthdays, which have no year to be invalid in', async () => {
    const { rest } = await birthdayRestaurant();
    const guest = await makeCustomer(rest.id, { birthdayMonth: 2, birthdayDay: 29 });

    const leapDay = new Date('2028-02-29T14:00:00Z');
    const summary = await runBirthdays(ORIGIN, leapDay);

    expect(summary).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([guest.email]);
  });
});

describe('birthday texts', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** A birthday campaign on both channels, with one consenting guest. */
  async function textingBirthday(custOver: Parameters<typeof makeCustomer>[1] = {}) {
    const { rest, campaign: camp } = await birthdayRestaurant();
    const db = await testDb();
    await db.update(campaign).set({ channels: 'both' }).where(eq(campaign.id, camp.id));
    const guest = await guestBornToday(rest.id, { smsConsentAt: new Date(), ...custOver });
    return { rest, campaign: camp, guest };
  }

  it('mails and texts the same guest about one offer', async () => {
    const { rest, guest } = await textingBirthday();

    const summary = await runBirthdays(ORIGIN, NOW);

    expect(summary).toMatchObject({ due: 1, sent: 1, sentSms: 1 });
    const { sendSms } = await smsSpy();
    const [to, sms] = sendSms.mock.calls[0];
    expect(to).toBe(guest.phone);
    expect(sms.body).toContain(rest.name);
    expect(sms.body).toContain('Happy birthday');

    const db = await testDb();
    const rows = await db.select().from(message).where(eq(message.customerId, guest.id));
    expect(rows.map((r) => r.channel).sort()).toEqual(['email', 'sms']);
    expect(new Set(rows.map((r) => r.offerId)).size).toBe(1);
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
  });

  it('sends email alone while the owner has not turned texts on', async () => {
    const { rest } = await birthdayRestaurant();
    await guestBornToday(rest.id, { smsConsentAt: new Date() });

    const summary = await runBirthdays(ORIGIN, NOW);

    expect(summary).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('texts a guest who unsubscribed from email but consented to texts', async () => {
    const { guest } = await textingBirthday({ emailOptedOutAt: new Date() });

    const summary = await runBirthdays(ORIGIN, NOW);

    expect(summary).toMatchObject({ sent: 0, sentSms: 1 });
    expect(await sentTo()).toEqual([]);
    const db = await testDb();
    const rows = await db.select().from(message).where(eq(message.customerId, guest.id));
    expect(rows.map((r) => r.channel)).toEqual(['sms']);
  });

  it('halves the batch for a both-channel campaign, not just the charge', async () => {
    // The budget is in units and the engine's limit in recipients, so the
    // conversion has to happen before the run, not after the subrequests are spent.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest } = await textingBirthday();
      for (let i = 0; i < BATCH / 2 + 3; i++) {
        await guestBornToday(rest.id, { smsConsentAt: new Date() });
      }

      const first = await runBirthdays(ORIGIN, NOW, { batchUnits: BATCH });

      expect(first).toMatchObject({ sent: BATCH / 2, sentSms: BATCH / 2 });
      expect(first.stopped).toBe(true);

      const second = await runBirthdays(ORIGIN, new Date(NOW.getTime() + 3_600_000));
      expect(second.sent).toBe(4);
      expect(new Set(await sentTo()).size).toBe(BATCH / 2 + 4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('halves the batch for a text-only campaign too', async () => {
    // channels='sms' is reachable by seed or admin SQL and must pay the texting rate.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, campaign: camp } = await birthdayRestaurant();
      const db = await testDb();
      await db.update(campaign).set({ channels: 'sms' }).where(eq(campaign.id, camp.id));
      for (let i = 0; i < BATCH / 2 + 3; i++) {
        await guestBornToday(rest.id, { smsConsentAt: new Date() });
      }

      const first = await runBirthdays(ORIGIN, NOW, { batchUnits: BATCH });

      expect(first).toMatchObject({ sent: 0, sentSms: BATCH / 2 });
      expect(first.stopped).toBe(true);

      const second = await runBirthdays(ORIGIN, new Date(NOW.getTime() + 3_600_000));
      expect(second.sentSms).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('comes back an hour later for a text the day’s budget refused', async () => {
    // The year anti-join is per channel: keyed on the email row alone this guest
    // would never be texted, and the run would never close.
    const { guest } = await textingBirthday();
    const db = await testDb();
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values ('sms:global', now(), 100000)`
    );

    const first = await runBirthdays(ORIGIN, NOW);
    expect(first).toMatchObject({ sent: 1, sentSms: 0 });
    // Charged before the claim, so the refusal wrote nothing.
    const after = await db.select().from(message).where(eq(message.customerId, guest.id));
    expect(after.map((r) => r.channel)).toEqual(['email']);

    await db.execute(sql`delete from rate_limit where key = 'sms:global'`);
    const second = await runBirthdays(ORIGIN, new Date(NOW.getTime() + 3_600_000));

    expect(second.sentSms).toBe(1);
    expect(await sentTo()).toHaveLength(1);
    const rows = await db.select().from(message).where(eq(message.customerId, guest.id));
    expect(rows.filter((r) => r.channel === 'email')).toHaveLength(1);
    expect(rows).toHaveLength(2);
  });
});
