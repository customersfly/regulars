import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo } from '../../tests/support/providers';
import {
  makeCustomer,
  makeMessage,
  makeOffer,
  makePartner,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { message, offer } from './db/schema';
import { AGE_OUT_BAND_MS, GAP_MS, SEQUENCE_PAGE, countAgedOut, runSequence } from './sequence';

const ORIGIN = 'https://test.local';
const NOW = new Date('2026-07-22T12:00:00Z');
const HOURS = 3_600_000;
const DAYS = 86_400_000;

/** An offer issued `daysAgo` days before NOW, unclicked unless told otherwise. */
async function offerAged(
  daysAgo: number,
  over: Parameters<typeof makeOffer>[1] = {},
  restOver: Parameters<typeof makeWelcomedGuest>[0] = {},
  custOver: Parameters<typeof makeWelcomedGuest>[1] = {}
) {
  const { rest, welcome, cust } = await makeWelcomedGuest(restOver, custOver);
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
    {
      issuedAt: new Date(NOW.getTime() - daysAgo * DAYS),
      ...over
    }
  );
  return { rest, welcome, cust, off };
}

/**
 * One restaurant, `size` guests, every offer issued at the same instant — the
 * shape a broadcast leaves behind. The whole cohort becomes due together four
 * days later, which is the case the drain exists for.
 */
async function cohort(size: number, daysAgo = 4.5) {
  const { rest, welcome } = await makeWelcomedGuest();
  const issuedAt = new Date(NOW.getTime() - daysAgo * DAYS);
  for (let i = 0; i < size; i++) {
    const cust = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { issuedAt }
    );
  }
  return { rest, welcome };
}

/**
 * The sequence paces with a real `setTimeout`, so a cohort of twenty is ten
 * seconds of genuine sleeping. Collapsed to zero — the pacing is not what these
 * tests are about. Not fake timers: PGlite's own async work resolves on real
 * timers and freezing the clock deadlocks it.
 */
function unpaced() {
  const realSetTimeout = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);
}

/**
 * Pacing that costs the run its clock but costs the suite nothing.
 *
 * A test about the deadline has to make time pass, and 35 seconds of real
 * sleeping is not a test. Only `Date` is faked — the timers themselves stay
 * real, because PGlite resolves its own async work on them and freezing those
 * deadlocks it — and the run's own paced sleeps advance the fake clock by
 * exactly what they asked to sleep for.
 *
 * **Only** sleeps of exactly `GAP_MS`, which is the tell for the sequence's
 * own pacing. The first version advanced on every `setTimeout` and passed here
 * while failing on CI: the stub is global, so PGlite's internal timers were
 * moving the clock too, by however much that machine happened to schedule.
 * Between the two stages that was enough to expire the run's deadline, and the
 * reminder stage opened on a dead clock — a green suite reporting a bug the
 * production code did not have.
 */
function virtuallyPaced() {
  const realSetTimeout = globalThis.setTimeout;
  let clock = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
  vi.stubGlobal('setTimeout', ((fn: () => void, ms?: number) => {
    if (ms === GAP_MS) {
      clock += ms;
      vi.setSystemTime(clock);
    }
    return realSetTimeout(fn, 0);
  }) as typeof setTimeout);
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

  it('still sends to a guest the run is days behind on', async () => {
    // The window is three days deep, which is what lets a cohort too large for
    // one tick drain over the following ones instead of ageing out unmailed.
    const { cust } = await offerAged(6.5);
    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('gives up rather than sending a week and a half late', async () => {
    // The window is bounded below as well as above, so the first run after an
    // outage sends at most three days' worth instead of every unclicked offer
    // ever issued. The cost is that anything older is skipped.
    await offerAged(7 + 1 / 24);
    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
  });

  it('leaves an offer alone once the guest has redeemed it in store', async () => {
    // The other engagement signal, and the same rule: a guest who showed the
    // gift to staff yesterday evening does not need reminding it exists.
    await offerAged(4.5, { redeemedAt: new Date(NOW.getTime() - 12 * HOURS) });

    const { reminders, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reminders.due).toBe(0);
    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([]);
  });

  it('leaves an offer alone once the guest has used their link', async () => {
    // Clicked half a day ago — recent enough that the review stage is not yet
    // owed either, so this run selects nothing at all.
    await offerAged(4.5, { clickedAt: new Date(NOW.getTime() - 12 * HOURS) });

    const { reminders } = await runSequence(ORIGIN, NOW);
    expect(reminders.due).toBe(0);
  });

  it.each<[string, Parameters<typeof makeWelcomedGuest>[0]]>([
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

/**
 * Triggered by the guest's click on their tracked ordering link — the closest
 * signal the system has to "they ordered" — and deliberately a day behind it,
 * so the ask lands after the food rather than beside the open cart.
 */
describe('the review-request stage', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('sends a day or two after the guest uses their link', async () => {
    const { cust } = await offerAged(6, {
      clickedAt: new Date(NOW.getTime() - (1 * DAYS + 1 * HOURS))
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('sends a day or two after an in-store redemption just the same', async () => {
    const { cust } = await offerAged(6, {
      redeemedAt: new Date(NOW.getTime() - (1 * DAYS + 1 * HOURS))
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('anchors on the earlier of the two signals, so a guest who did both is asked once', async () => {
    // Clicked five days ago and redeemed in store yesterday: the window opened
    // on the click and has since closed, and the later redemption must not
    // re-open it. (Had the click's own window been served, `claimMessage`
    // would refuse a second row anyway — but the select must not even offer
    // it.) The reverse order is the same rule with the stamps swapped.
    await offerAged(8, {
      clickedAt: new Date(NOW.getTime() - 5 * DAYS),
      redeemedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    });
    await offerAged(8, {
      redeemedAt: new Date(NOW.getTime() - 5 * DAYS),
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([]);

    // And when the earlier signal is the one inside the window, it is served
    // once — the later one adds nothing.
    const { cust } = await offerAged(6, {
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS),
      redeemedAt: new Date(NOW.getTime() - 2 * HOURS)
    });
    const again = await runSequence(ORIGIN, NOW);
    expect(again.reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('waits a day after the click before asking', async () => {
    // A click two hours old is an order still on its way. The ask follows the
    // meal, not the checkout.
    await offerAged(6, { clickedAt: new Date(NOW.getTime() - 2 * HOURS) });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([]);
  });

  it('gives up once the order is old news', async () => {
    await offerAged(6, { clickedAt: new Date(NOW.getTime() - (3 * DAYS + 1 * HOURS)) });
    const { reviewRequests } = await runSequence(ORIGIN, NOW);
    expect(reviewRequests.due).toBe(0);
  });

  it('leaves alone a click whose request already went out', async () => {
    // What stops a repeated run double-sending: the row, not the clock. Any
    // row blocks — this one is the success case.
    const { rest, welcome, cust, off } = await offerAged(6, {
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    });
    await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { kind: 'review-request', channel: 'email', status: 'sent' }
    );

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([]);
  });

  it('leaves alone one whose request was written and failed', async () => {
    // A `failed` row is still a claim, so it blocks this query by design: that
    // guest belongs to the admin retry worklist, not to forty-eight more
    // attempts at a dead address.
    const { rest, welcome, cust, off } = await offerAged(6, {
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    });
    await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { kind: 'review-request', channel: 'email', status: 'failed', error: 'bounced' }
    );

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([]);
  });

  it('skips a restaurant with no review link, which is not an error', async () => {
    await offerAged(
      6,
      { clickedAt: new Date(NOW.getTime() - 1.5 * DAYS) },
      {
        googleReviewUrl: null
      }
    );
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
    // between sends. A guest who uses their link in that gap must not then be
    // told their gift is still waiting — and the row stays as the record that
    // the stage was considered and consciously dropped.
    //
    // The batch is ordered oldest-first, so the 4.6-day-old offer is sent
    // first and the 4.4-day-old one is still queued behind it. That is the one
    // whose guest orders.
    const earlier = await offerAged(4.6);
    const queued = await offerAged(4.4);

    const db = await testDb();
    const { sendEmail } = await emailSpy();
    sendEmail.mockImplementation(async () => {
      await db.update(offer).set({ clickedAt: NOW }).where(eq(offer.id, queued.off.id));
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

describe('draining the window', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('sends a cohort larger than one page in a single run', async () => {
    // The bug this exists for: a run sent one page and stopped, so an offer
    // drop bigger than 24 pages a day left the remainder to age out of the
    // window with no row and no error anywhere. Nothing about the claim needed
    // fixing — only that the stage keep asking.
    unpaced();
    await cohort(SEQUENCE_PAGE + 5);

    const first = await runSequence(ORIGIN, NOW);

    expect(first.reminders).toMatchObject({ sent: SEQUENCE_PAGE + 5, stopped: false });
    expect(new Set(await sentTo()).size).toBe(SEQUENCE_PAGE + 5);

    // And the second pass of that run did not re-send the first pass's guests.
    const second = await runSequence(ORIGIN, NOW);
    expect(second.reminders.due).toBe(0);
  });

  it('stops on the budget and picks up where it left off', async () => {
    await cohort(3);

    const first = await runSequence(ORIGIN, NOW, { budgetUnits: 2 });
    expect(first.reminders).toMatchObject({ sent: 2, stopped: true });

    const second = await runSequence(ORIGIN, NOW);
    expect(second.reminders).toMatchObject({ sent: 1, stopped: false });
    // Three guests, three emails: the stop cost nobody a duplicate.
    expect(new Set(await sentTo()).size).toBe(3);
  });

  it('claims nothing at all when the deadline has already passed', async () => {
    // A deadline stop must land *between* rows, never mid-row: a claim written
    // and then abandoned would block that stage from ever being sent again.
    await offerAged(4.5);

    const first = await runSequence(ORIGIN, NOW, { deadlineMs: 0 });
    expect(first.reminders).toMatchObject({ claimed: 0, sent: 0, stopped: true });
    expect(await sentTo()).toEqual([]);

    const second = await runSequence(ORIGIN, NOW);
    expect(second.reminders.sent).toBe(1);
  });

  it('holds a quarter of the run’s clock back too, not just its budget', async () => {
    // Reserving units alone reserved nothing where it matters most. An email
    // costs one unit and half a second, so on the default email-only sequence
    // the clock runs out long before the budget: reviews could spend the whole
    // deadline while a quarter of the units sat nominally reserved, and the
    // reminder stage would open on an expired clock and send nobody anything.
    //
    // Eight sends' worth of clock, so the reserve is the last two: reviews go
    // at 0, 1 … 5 and are cut off at 6 with budget to spare, reminders get 6
    // and 7. Counted in `GAP_MS` rather than milliseconds so the arithmetic
    // survives a change to the pacing.
    virtuallyPaced();
    for (let i = 0; i < 10; i++) {
      await offerAged(6, { clickedAt: new Date(NOW.getTime() - 1.5 * DAYS) });
    }
    await cohort(5);

    const { reminders, reviewRequests } = await runSequence(ORIGIN, NOW, {
      deadlineMs: 8 * GAP_MS
    });

    expect(reviewRequests).toMatchObject({ sent: 6, stopped: true });
    expect(reminders).toMatchObject({ sent: 2, stopped: true });
  });

  it('holds a quarter of the run back for reminders', async () => {
    // Reviews drain first, so without a floor a steady stream of them takes
    // every unit of every tick and the reminder stage sends nothing — the
    // silent age-out this loop exists to end, arriving by the other road. The
    // floor is a share of the run rather than a constant so that a smaller
    // budget still splits.
    unpaced();
    await cohort(5);
    for (let i = 0; i < 10; i++) {
      await offerAged(6, { clickedAt: new Date(NOW.getTime() - 1.5 * DAYS) });
    }

    // A quarter of 8 is 2, so reviews may spend 6 and reminders keep the rest.
    const { reminders, reviewRequests } = await runSequence(ORIGIN, NOW, { budgetUnits: 8 });

    expect(reviewRequests).toMatchObject({ sent: 6, stopped: true });
    expect(reminders.sent).toBe(2);
  });

  it('spends the run on review requests before reminders', async () => {
    // The two stages share one budget, so order is a policy: a broadcast's
    // reminder cohort going first would spend the whole run and leave the
    // review requests — whose window is a day, not three — unsent.
    unpaced();
    await cohort(4);
    await offerAged(6, { clickedAt: new Date(NOW.getTime() - 1.5 * DAYS) });

    const { reminders, reviewRequests } = await runSequence(ORIGIN, NOW, { budgetUnits: 2 });

    expect(reviewRequests.sent).toBe(1);
    expect(reminders.sent).toBe(1);
  });
});

describe('counting what left the window unsent', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const HOUR = 3_600_000;
  /** Just past the reminder window's lower bound, inside the band. */
  const JUST_LOST = 7 + 1 / 24;

  it('counts an offer that fell out of the reminder window still owed', async () => {
    await offerAged(JUST_LOST);
    expect(await countAgedOut('reminder', NOW)).toBe(1);
  });

  it('does not count one that is still inside the window', async () => {
    // Due, not lost. The sender will get to it on this very tick.
    await offerAged(6.5);
    expect(await countAgedOut('reminder', NOW)).toBe(0);
  });

  it('does not count one that fell out longer ago than the band', async () => {
    await offerAged(7 + (AGE_OUT_BAND_MS + HOUR) / 86_400_000);
    expect(await countAgedOut('reminder', NOW)).toBe(0);
  });

  it('does not count one that was actually sent', async () => {
    // The whole point of borrowing `stillOwed` rather than counting by age: a
    // guest who got their reminder on the last tick before the window closed is
    // not a loss, and a counter keyed on the date alone would say they were.
    const { rest, cust, off } = await offerAged(JUST_LOST);
    await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: off.campaignId, offerId: off.id },
      { kind: 'reminder', channel: 'email', status: 'sent', sentAt: NOW }
    );
    expect(await countAgedOut('reminder', NOW)).toBe(0);
  });

  it('does not count a send the sender would never have made', async () => {
    // Every predicate the sender applies, applied here too — otherwise the
    // number reports losses that were deliberate policy.
    await offerAged(JUST_LOST, {}, { isDemo: true });
    await offerAged(JUST_LOST, {}, { pausedAt: NOW });
    await offerAged(JUST_LOST, {}, {}, { emailOptedOutAt: NOW });
    await offerAged(JUST_LOST, { clickedAt: new Date(NOW.getTime() - 4 * DAYS) });
    await offerAged(JUST_LOST, { redeemedAt: new Date(NOW.getTime() - 4 * DAYS) });

    expect(await countAgedOut('reminder', NOW)).toBe(0);
  });

  it('counts a review request that fell out of its own window', async () => {
    await offerAged(6, { clickedAt: new Date(NOW.getTime() - (3 * DAYS + HOUR)) });
    // An in-store redemption ages out of the same window by the same rule.
    await offerAged(6, { redeemedAt: new Date(NOW.getTime() - (3 * DAYS + HOUR)) });
    expect(await countAgedOut('review-request', NOW)).toBe(2);
    // ...and not against the other stage, whose window it never entered.
    expect(await countAgedOut('reminder', NOW)).toBe(0);
  });

  it('takes a wider band when asked, which is what the admin page does', async () => {
    await offerAged(7 + 12 / 24);
    expect(await countAgedOut('reminder', NOW)).toBe(0);
    expect(await countAgedOut('reminder', NOW, 24 * HOUR)).toBe(1);
  });

  it('reports the loss on the run summary and warns about it once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await offerAged(JUST_LOST);

    const { reminders, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reminders.agedOut).toBe(1);
    expect(reviewRequests.agedOut).toBe(0);
    const lines = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('unsent'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('1 reminder(s)');
  });

  it('says nothing at all when nothing was lost', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await offerAged(4.5);

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, agedOut: 0 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('unsent'))).toEqual([]);
  });
});

/**
 * A partner sign's offers follow the same two stages the welcome offer's do —
 * it is the welcome offer through another door, and a guest who joined from a
 * sign in a partner's window is on their first visit exactly as one who
 * scanned the table card is (`STAGE_CAMPAIGN_TYPES`, decisions.md §52).
 */
describe('offers issued by a partner sign', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** A guest who joined from a sign, holding an offer issued `daysAgo` days ago. */
  async function signOfferAged(daysAgo: number, over: Parameters<typeof makeOffer>[1] = {}) {
    const { rest } = await makeWelcomedGuest();
    const sign = await makePartner(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: sign.campaign.id },
      { issuedAt: new Date(NOW.getTime() - daysAgo * DAYS), ...over }
    );
    return { rest, sign, cust, off };
  }

  it('gets the reminder, four days after an unused offer', async () => {
    const { cust } = await signOfferAged(4 + 1 / 24);

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('gets the review request, a day or two after the guest uses their link', async () => {
    const { cust } = await signOfferAged(6, {
      clickedAt: new Date(NOW.getTime() - (1 * DAYS + 1 * HOURS))
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toEqual([cust.email]);
  });
});
