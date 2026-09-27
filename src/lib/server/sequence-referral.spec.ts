import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { virtuallyPaced } from '../../tests/support/pacing';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeReferral,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { campaign, message } from './db/schema';
import { SEQUENCE_GAP_MS } from './delivery';
import { runSequence } from './sequence';
import { countAgedOut } from './stages';

const ORIGIN = 'https://test.local';
// Noon in New York, the seeded restaurants' zone: invites only go out in the daytime there.
const NOW = new Date('2026-07-22T16:00:00Z');
const HOURS = 3_600_000;
const DAYS = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAYS);

/** Two hours ago: inside the invite's window, a day short of the review request's. */
const THIS_MORNING = 2 / 24;
/** Inside the review request's window, a day past the invite's. */
const TWO_DAYS = 2;

/** A restaurant with its welcome campaign and, unless told otherwise, the programme switched on. */
async function restaurantWithProgramme(
  opts: {
    programme?: Parameters<typeof makeReferral>[1] | false;
    rest?: Parameters<typeof makeRestaurant>[0];
  } = {}
) {
  const rest = await makeRestaurant(opts.rest);
  const { campaign: welcome } = await makeWelcome(rest.id);
  const referral =
    opts.programme === false ? null : (await makeReferral(rest.id, opts.programme)).campaign;
  return { rest, welcome, referral };
}

/** A guest whose welcome gift was redeemed `daysAgo` days before NOW. */
async function redeemedGuest(
  scope: { rest: { id: string }; welcome: { id: string } },
  daysAgo: number,
  custOver: Parameters<typeof makeCustomer>[1] = {}
) {
  const cust = await makeCustomer(scope.rest.id, custOver);
  const off = await makeOffer(
    { restaurantId: scope.rest.id, customerId: cust.id, campaignId: scope.welcome.id },
    { issuedAt: ago(daysAgo + 1), redeemedAt: ago(daysAgo) }
  );
  return { cust, off };
}

async function rowsFor(offerId: string) {
  const db = await testDb();
  return db
    .select({ kind: message.kind, channel: message.channel, campaignId: message.campaignId })
    .from(message)
    .where(eq(message.offerId, offerId));
}

describe('the referral invite stage', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('invites a guest an hour after they used their gift', async () => {
    const scope = await restaurantWithProgramme();
    const { cust, off } = await redeemedGuest(scope, 0.5 / 24);

    const early = await runSequence(ORIGIN, NOW);
    expect(early.referralInvites.due).toBe(0);

    // The next hourly pass: an hour and a half after the visit.
    const onTime = await runSequence(ORIGIN, new Date(NOW.getTime() + HOURS));
    expect(onTime.referralInvites).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(onTime.reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([cust.email]);
    // Ledgered about the welcome offer, under the programme: its figures and its off switch.
    expect(await rowsFor(off.id)).toEqual([
      { kind: 'referral-invite', channel: 'email', campaignId: scope.referral!.id }
    ]);
  });

  it('asks the same guest for a review a day after the visit, as it always has', async () => {
    const scope = await restaurantWithProgramme();
    const { off } = await redeemedGuest(scope, THIS_MORNING);
    await runSequence(ORIGIN, NOW);

    // Later the same day: the invite has gone and the review is not due yet.
    const sameDay = await runSequence(ORIGIN, new Date(NOW.getTime() + 3 * HOURS));
    expect(sameDay.referralInvites.due).toBe(0);
    expect(sameDay.reviewRequests.due).toBe(0);

    const nextDay = await runSequence(ORIGIN, new Date(NOW.getTime() + 1 * DAYS));
    expect(nextDay.referralInvites.due).toBe(0);
    expect(nextDay.reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect((await rowsFor(off.id)).map((r) => r.kind).sort()).toEqual([
      'referral-invite',
      'review-request'
    ]);
  });

  it('never owes a guest the invite and the review in one pass', async () => {
    // The invite's window closes where the review's opens. A guest the job never
    // reached in their first day gets the review, not both.
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 1 + 1 / 24);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('holds an invite overnight rather than texting after a late dinner', async () => {
    const scope = await restaurantWithProgramme({ programme: { channels: 'both' } });
    // Used their gift at 8pm in New York, eight hours after NOW.
    await redeemedGuest(scope, -8 / 24, { smsConsentAt: new Date() });
    // 9:30pm the same evening: an hour and a half after the visit.
    const lateEvening = new Date('2026-07-23T01:30:00Z');

    const night = await runSequence(ORIGIN, lateEvening);
    expect(night.referralInvites.due).toBe(0);

    // 8:07am: still held. 9:07am: the first pass of the morning sends it.
    const tooEarly = await runSequence(ORIGIN, new Date('2026-07-23T12:07:00Z'));
    expect(tooEarly.referralInvites.due).toBe(0);
    const morning = await runSequence(ORIGIN, new Date('2026-07-23T13:07:00Z'));
    expect(morning.referralInvites).toMatchObject({ sent: 1, sentSms: 1 });
  });

  it('judges daytime by the restaurant’s own clock', async () => {
    // Noon in New York is 1am the next day in Tokyo.
    const scope = await restaurantWithProgramme({ rest: { timezone: 'Asia/Tokyo' } });
    await redeemedGuest(scope, THIS_MORNING);

    expect((await runSequence(ORIGIN, NOW)).referralInvites.due).toBe(0);
  });

  it('still invites a guest the run is hours behind on', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 20 / 24);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ due: 1, sent: 1 });
    expect(reviewRequests.due).toBe(0);
  });

  it('carries the personal link and the reward in the mail', async () => {
    const scope = await restaurantWithProgramme();
    const { cust } = await redeemedGuest(scope, THIS_MORNING);

    await runSequence(ORIGIN, NOW);

    const { sendEmail } = await emailSpy();
    const mail = sendEmail.mock.calls[0][1];
    expect(mail.text).toContain(`${ORIGIN}/r/${cust.referralCode}`);
    expect(mail.text).toContain('$5 off $15');
  });

  it('never invites a guest who joined through a partner code', async () => {
    const scope = await restaurantWithProgramme();
    const partner = await makePartner(scope.rest.id);
    await redeemedGuest(scope, THIS_MORNING, { partnerId: partner.id });
    await redeemedGuest(scope, TWO_DAYS, { partnerId: partner.id });

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('invites nobody while the programme is off, or at a restaurant with none', async () => {
    const off = await restaurantWithProgramme({ programme: { status: 'draft' } });
    await redeemedGuest(off, THIS_MORNING);
    await redeemedGuest(off, TWO_DAYS);
    const none = await restaurantWithProgramme({ programme: false });
    await redeemedGuest(none, THIS_MORNING);
    await redeemedGuest(none, TWO_DAYS);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    // The review request does not depend on the programme either way.
    expect(reviewRequests).toMatchObject({ due: 2, sent: 2 });
  });

  it('still invites at a restaurant with no review link', async () => {
    const scope = await restaurantWithProgramme({ rest: { googleReviewUrl: null } });
    await redeemedGuest(scope, THIS_MORNING);
    await redeemedGuest(scope, TWO_DAYS);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ due: 1, sent: 1 });
    expect(reviewRequests.due).toBe(0);
  });

  it('invites a referred friend too, so the programme chains', async () => {
    const scope = await restaurantWithProgramme();
    const referrer = await makeCustomer(scope.rest.id);
    const { cust: friend } = await redeemedGuest(scope, THIS_MORNING, {
      referredByCustomerId: referrer.id
    });

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ due: 1, sent: 1 });
    expect(await sentTo()).toContain(friend.email);
  });

  it('does not invite while the reward has no offer to promise', async () => {
    const scope = await restaurantWithProgramme({ programme: false });
    // A programme whose only offer is retired.
    await makeReferral(scope.rest.id, {}, [{ retiredAt: new Date() }]);
    await redeemedGuest(scope, THIS_MORNING);

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
  });

  it('skips demo and paused restaurants', async () => {
    const demo = await restaurantWithProgramme({ rest: { isDemo: true } });
    await redeemedGuest(demo, THIS_MORNING);
    const paused = await restaurantWithProgramme({ rest: { pausedAt: new Date() } });
    await redeemedGuest(paused, THIS_MORNING);

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
  });

  it('texts the invite when the programme sends on both channels', async () => {
    const scope = await restaurantWithProgramme({ programme: { channels: 'both' } });
    const { cust } = await redeemedGuest(scope, THIS_MORNING, { smsConsentAt: new Date() });

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ sent: 1, sentSms: 1 });
    const { sendSms } = await smsSpy();
    const body = sendSms.mock.calls[0][1].body;
    expect(body).toContain(`${ORIGIN}/r/${cust.referralCode}`);
    expect(body).toContain('Reply STOP to opt out');
  });

  it('does not text the invite while the programme is email only', async () => {
    const scope = await restaurantWithProgramme({ programme: { channels: 'email' } });
    await redeemedGuest(scope, THIS_MORNING, { smsConsentAt: new Date() });

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ sent: 1, sentSms: 0 });
  });

  it('sends the invite once, and leaves a failed one to the admin', async () => {
    const scope = await restaurantWithProgramme();
    const { off } = await redeemedGuest(scope, THIS_MORNING);
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, error: 'bounced' });

    const first = await runSequence(ORIGIN, NOW);
    const again = await runSequence(ORIGIN, NOW);

    expect(first.referralInvites).toMatchObject({ sent: 0, failed: 1 });
    expect(again.referralInvites.due).toBe(0);
    const db = await testDb();
    const [row] = await db
      .select({ status: message.status })
      .from(message)
      .where(and(eq(message.offerId, off.id), eq(message.kind, 'referral-invite')));
    expect(row.status).toBe('failed');
  });

  it('stops inviting the moment the owner switches the programme off', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, THIS_MORNING);
    const db = await testDb();
    await db.update(campaign).set({ status: 'draft' }).where(eq(campaign.id, scope.referral!.id));

    expect((await runSequence(ORIGIN, NOW)).referralInvites.due).toBe(0);
  });
});

describe('referral age-out and order', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('counts an invite that left its window unsent', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 1 + 1 / 24);

    expect(await countAgedOut('referral-invite', NOW)).toBe(1);
    // That guest is not an aged-out review: theirs has only just opened.
    expect(await countAgedOut('review-request', NOW)).toBe(0);
  });

  it('does not count an invite held overnight as lost', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 14 / 24);

    expect(await countAgedOut('referral-invite', NOW)).toBe(0);
  });

  it('counts a lost review request the same with or without a programme', async () => {
    const withOne = await restaurantWithProgramme();
    await redeemedGuest(withOne, 3 + 1 / 24);
    const without = await restaurantWithProgramme({ programme: false });
    await redeemedGuest(without, 3 + 1 / 24);

    expect(await countAgedOut('review-request', NOW)).toBe(2);
    expect(await countAgedOut('referral-invite', NOW)).toBe(0);
  });

  it('keeps a fault in the invite stage from costing the review requests their pass', async () => {
    // A timezone Postgres rejects throws inside `inviteHours`, mid-query.
    const broken = await restaurantWithProgramme({ rest: { timezone: 'Not/AZone' } });
    await redeemedGuest(broken, THIS_MORNING);
    const fine = await restaurantWithProgramme({ programme: false });
    await redeemedGuest(fine, TWO_DAYS);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.errors).toBe(1);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('spends the clock on invites before review requests', async () => {
    virtuallyPaced();
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, THIS_MORNING);
    await redeemedGuest(scope, TWO_DAYS);

    // Room for exactly one email in the whole pass.
    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW, {
      deadlineMs: SEQUENCE_GAP_MS
    });

    expect(referralInvites.sent).toBe(1);
    expect(reviewRequests).toMatchObject({ sent: 0, stopped: true });
  });
});
