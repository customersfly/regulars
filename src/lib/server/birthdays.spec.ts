import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import { makeCustomer, makeRestaurant } from '../../tests/support/seed';
import { campaign, campaignRun, customer, message, offer, offerTemplate } from './db/schema';
import { runBirthdays } from './birthdays';

/**
 * The ceiling these tests drive, passed in rather than taken from
 * `BIRTHDAY_BATCH`. The production constant is 200 — a number chosen because a
 * whole invocation makes it free — and seeding 203 guests to watch a batch stop
 * tests the harness's patience rather than the batch. What matters is that the
 * ceiling is *honoured*, which any number proves.
 */
const BATCH = 6;

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../tests/support/providers')).smsMock()
);

/**
 * The birthday automation.
 *
 * Every case fixes an instant and a timezone rather than leaning on the real
 * clock: the whole feature is "what day is it *there*", so a test that used
 * `new Date()` would pass or fail depending on the hour it ran.
 */

const ORIGIN = 'https://test.local';
// 14:00 UTC is 10:00 in New York — past the 9am send hour — and 06:00 in Los
// Angeles, which is not. One instant, two answers, which is the point.
const NOW = new Date('2026-07-30T14:00:00Z');
const TODAY = { month: 7, day: 30 };

/** A restaurant with a birthday campaign, active unless told otherwise. */
async function birthdayRestaurant(
  over: Parameters<typeof makeRestaurant>[0] = {},
  status = 'active'
) {
  const db = await testDb();
  const rest = await makeRestaurant({ timezone: 'America/New_York', ...over });
  const [template] = await db
    .insert(offerTemplate)
    .values({
      restaurantId: rest.id,
      name: 'Birthday offer',
      description: 'A free dessert to celebrate your birthday',
      expiryDays: 30
    })
    .returning();
  const [camp] = await db
    .insert(campaign)
    .values({
      restaurantId: rest.id,
      type: 'birthday',
      name: 'Birthday offer',
      templateId: template.id,
      channels: 'email',
      status
    })
    .returning();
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
    // The load-bearing one. `campaign_run_live_uq` only stops two runs being
    // live at once; once the first finished, nothing but `run_key` stops a
    // second run existing for the same date — and a second run means a new
    // run_id, which both dedup indexes treat as untouched work.
    const { rest } = await birthdayRestaurant();
    await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);
    const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(second).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toHaveLength(1);
  });

  it('waits until 9am where the restaurant is', async () => {
    // Same instant as the passing case above; Los Angeles is simply not there
    // yet. Without the local-hour check this guest would be wished a happy
    // birthday at six in the morning.
    const { rest } = await birthdayRestaurant({ timezone: 'America/Los_Angeles' });
    await guestBornToday(rest.id);

    expect(await runBirthdays(ORIGIN, NOW)).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toEqual([]);

    // Five hours later it is 11:00 there, and the same guest is due.
    const later = await runBirthdays(ORIGIN, new Date('2026-07-30T19:00:00Z'));
    expect(later).toMatchObject({ due: 1, sent: 1 });
  });

  it('sends nothing while the campaign is still a draft', async () => {
    // The state every birthday campaign is created in. This is the whole of
    // the owner's on/off switch, so it is worth asserting rather than assuming.
    const { rest } = await birthdayRestaurant({}, 'draft');
    await guestBornToday(rest.id);

    expect(await runBirthdays(ORIGIN, NOW)).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toEqual([]);
  });

  it('skips a guest who opted out of email', async () => {
    const { rest } = await birthdayRestaurant();
    await guestBornToday(rest.id, { emailOptedOutAt: new Date() });

    const summary = await runBirthdays(ORIGIN, NOW);

    // Still due — the restaurant's day was dealt with — but nobody to mail.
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
    // No birthday at all: both columns null, which the CHECK requires together.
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
    expect(issued.description).toBe('A free dessert to celebrate your birthday');
    // Keyed to the run, which is what stops next year's offer colliding with
    // this one — see decisions.md on `offer_customer_active_uq`.
    expect(issued.runId).not.toBeNull();

    const [run] = await db.select().from(campaignRun).where(eq(campaignRun.id, issued.runId!));
    expect(run.runKey).toBe('2026-07-30');
    // Closed before the tick returned, so tomorrow's run is not blocked by it.
    expect(run.status).toBe('done');
  });

  it('finishes a day a dead tick left half-done', async () => {
    // A Worker cut off mid-send leaves the run `running` under today's key. If
    // that were treated as "today is taken", every later tick would skip the
    // restaurant and the guests it never reached would wait a year.
    const db = await testDb();
    const { rest, campaign: camp } = await birthdayRestaurant();
    const reached = await guestBornToday(rest.id);
    const stranded = await guestBornToday(rest.id);

    // Stand in for the interrupted tick: today's run is open, and one guest
    // already has their claim, exactly as the dead invocation would have left it.
    const [run] = await db
      .insert(campaignRun)
      .values({ campaignId: camp.id, status: 'running', plannedRecipients: 2, runKey: '2026-07-30' })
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

    // Only the guest the dead tick missed, and the claim index is what keeps
    // the other one from being mailed twice.
    expect(summary).toMatchObject({ sent: 1 });
    expect(await sentTo()).toEqual([stranded.email]);

    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
    expect(after.status).toBe('done');
  });

  it('gives the claim back when the provider rate-limits, and mails them next tick', async () => {
    // Settling a rate-limited send as `failed` would satisfy the claim index
    // for good, and this guest would never be retried for their own birthday.
    const db = await testDb();
    const { sendEmail } = await emailSpy();
    const { rest } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    sendEmail.mockResolvedValueOnce({ ok: false, error: 'Too many requests', rateLimited: true });
    const first = await runBirthdays(ORIGIN, NOW);

    expect(first).toMatchObject({ sent: 0, failed: 0, stopped: true });
    // Nothing settled: the claim was handed back rather than burned.
    expect(await db.select().from(message)).toHaveLength(0);

    const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(second).toMatchObject({ sent: 1 });
    expect(await sentTo()).toEqual([guest.email, guest.email]);
  });

  it('stops at the batch ceiling and carries on next tick', async () => {
    // The job paces with a real `setTimeout`, so a full batch is ~8s of genuine
    // sleeping. Collapsed to zero: the pacing is not what this test is about,
    // and the ordering it asserts is unaffected. Not fake timers — PGlite's own
    // async work resolves on real timers and freezing the clock deadlocks it.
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
      // Everyone exactly once, across the two ticks.
      expect(new Set(await sentTo()).size).toBe(BATCH + 3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let an overlapping tick close a run still being sent', async () => {
    // Two ticks can overlap — Cloudflare's cron is at-least-once, and a manual
    // curl is a second source. The later one resumes the same run, finds every
    // guest already claimed, sends nothing, and used to mark the day done while
    // the first was still mid-list. If the first then died, its unreached
    // guests were stranded for a year: the very failure resuming exists to
    // prevent, arriving by another road.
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

    // Still open while the first tick had three guests to go.
    expect(statusDuring).toBe('running');
    // And closed once it genuinely finished them.
    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.campaignId, camp.id));
    expect(after.status).toBe('done');
    expect(await sentTo()).toHaveLength(4);
  });

  it('does not re-touch a guest it already reached when the run resumes', async () => {
    // A resumed run used to walk the whole day again, which was wasteful and
    // then wrong: `offer_customer_active_uq` is partial on `redeemed_at is
    // null`, so a guest who redeemed between ticks fell out of the index,
    // `ensureOffer`'s insert stopped conflicting, and they were issued a second
    // live code nobody told them about.
    const db = await testDb();
    const { rest, campaign: camp } = await birthdayRestaurant();
    const guest = await guestBornToday(rest.id);

    await runBirthdays(ORIGIN, NOW);
    // They walk in and redeem it the same afternoon.
    await db.update(offer).set({ redeemedAt: new Date() }).where(eq(offer.customerId, guest.id));
    // Reopen the run, as a tick cut off mid-send would have left it.
    await db
      .update(campaignRun)
      .set({ status: 'running' })
      .where(eq(campaignRun.campaignId, camp.id));

    const second = await runBirthdays(ORIGIN, new Date('2026-07-30T18:00:00Z'));

    expect(second).toMatchObject({ sent: 0, errors: 0 });
    // One offer, and one email, for one birthday.
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
    expect(await sentTo()).toHaveLength(1);
  });

  it('holds the batch ceiling when nothing actually sends', async () => {
    // The ceiling is there to bound subrequests, and a recipient costs the same
    // three round trips whether the send succeeds or throws. Budgeting by
    // `sent + failed` charged nothing for a batch that failed, so the next
    // restaurant started again with the whole ceiling: three of them ran 180
    // recipients against a limit of 60, and the tick reported itself complete.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      for (let r = 0; r < 3; r++) {
        const { rest } = await birthdayRestaurant();
        for (let i = 0; i < BATCH; i++) await guestBornToday(rest.id);
      }

      const { sendEmail } = await emailSpy();
      // The provider throws rather than returning `{ok: false}` — a socket
      // reset, a DNS blip. Neither `sent` nor `failed` counts it.
      sendEmail.mockRejectedValue(new Error('socket hang up'));

      const summary = await runBirthdays(ORIGIN, NOW, { batchUnits: BATCH });

      expect(sendEmail.mock.calls.length).toBeLessThanOrEqual(BATCH);
      // And it says so, rather than reporting a clean tick over a ceiling it
      // quietly blew through.
      expect(summary.stopped).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('gives one offer a year even if the birthday moves', async () => {
    // Written directly, because the public signup form can no longer do this —
    // a birthday is fill-once there (decisions.md §19). This is an admin edit,
    // or the Phase 2 preference centre. Deduplicating on today's run alone, a
    // guest mailed on the 30th whose birthday then moved to the 31st would
    // collect another offer the next day, and again the day after.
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
    // The other half of the same rule, and the one a year-wide anti-join could
    // plausibly break: 2027 must not be excluded by 2026's send. This is the
    // silent-collision failure decisions.md §11 was written about.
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

    // 2027 is not a leap year, and the automation does not care: it matches on
    // month and day, so the guest is reached on the 29th whenever one exists.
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
    // One present, not two.
    expect(new Set(rows.map((r) => r.offerId)).size).toBe(1);
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
  });

  it('sends email alone while the owner has not turned texts on', async () => {
    // The default a birthday campaign is created with: a birthday text is a
    // second, unprompted message on a channel the guest has heard from once.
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
    // The tick's budget is in units and the engine's limit is in recipients,
    // so the conversion has to happen *before* the run: handed `limit: 60`, a
    // both-channel campaign would work sixty guests at two units each and only
    // be charged after the subrequests were already spent — double the ceiling
    // the charge exists to enforce.
    //
    // Pacing collapsed exactly as in "stops at the batch ceiling": sixty paced
    // sends are ~8s of genuine sleeping this test is not about.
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

      // The rest go out on the next tick, an hour later on the same day.
      const second = await runBirthdays(ORIGIN, new Date(NOW.getTime() + 3_600_000));
      expect(second.sent).toBe(4);
      expect(new Set(await sentTo()).size).toBe(BATCH / 2 + 4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('halves the batch for a text-only campaign too', async () => {
    // A text alone is ~6 subrequests against email's ~4, so a channels='sms'
    // campaign — reachable by seed or admin SQL even though no UI writes it —
    // must pay the texting rate, not the email one. Charged as email-only it
    // would run 60 recipients at ~360 subrequests against the ~280 the cron
    // endpoint budgets for this job.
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
    // The year anti-join is per channel now. Keyed on the email row alone this
    // guest would count as reached and never be texted — and the run, still
    // owing them a text, would never close either.
    const { guest } = await textingBirthday();
    const db = await testDb();
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values ('sms:global', now(), 100000)`
    );

    const first = await runBirthdays(ORIGIN, NOW);
    expect(first).toMatchObject({ sent: 1, sentSms: 0 });
    // Charged before the claim, so the refusal wrote nothing at all.
    const after = await db.select().from(message).where(eq(message.customerId, guest.id));
    expect(after.map((r) => r.channel)).toEqual(['email']);

    await db.execute(sql`delete from rate_limit where key = 'sms:global'`);
    const second = await runBirthdays(ORIGIN, new Date(NOW.getTime() + 3_600_000));

    expect(second.sentSms).toBe(1);
    // ...and nobody was mailed twice on the way through.
    expect(await sentTo()).toHaveLength(1);
    const rows = await db.select().from(message).where(eq(message.customerId, guest.id));
    expect(rows.filter((r) => r.channel === 'email')).toHaveLength(1);
    expect(rows).toHaveLength(2);
  });
});
