import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import {
  makeCustomer,
  makeMessage,
  makeOffer,
  makePartner,
  makeReferral,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { campaign, message } from './db/schema';
import { countAgedOut, runSequence } from './sequence';

const ORIGIN = 'https://test.local';
const NOW = new Date('2026-07-22T12:00:00Z');
const DAYS = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAYS);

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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('invites a guest who joined at the restaurant, in the slot the review request had', async () => {
    const scope = await restaurantWithProgramme();
    const { cust, off } = await redeemedGuest(scope, 2);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toEqual([cust.email]);
    // Ledgered about the welcome offer, under the programme: its figures and its off switch.
    expect(await rowsFor(off.id)).toEqual([
      { kind: 'referral-invite', channel: 'email', campaignId: scope.referral!.id }
    ]);
  });

  it('carries the personal link and the reward in the mail', async () => {
    const scope = await restaurantWithProgramme();
    const { cust } = await redeemedGuest(scope, 2);

    await runSequence(ORIGIN, NOW);

    const { sendEmail } = await emailSpy();
    const mail = sendEmail.mock.calls[0][1];
    expect(mail.text).toContain(`${ORIGIN}/r/${cust.referralCode}`);
    expect(mail.text).toContain('$5 off $15');
  });

  it('asks the invited guest for a review a week on, not beside the invite', async () => {
    const scope = await restaurantWithProgramme();
    const { off } = await redeemedGuest(scope, 8);
    await makeMessage(
      {
        restaurantId: scope.rest.id,
        customerId: off.customerId,
        campaignId: scope.referral!.id,
        offerId: off.id
      },
      { kind: 'referral-invite' }
    );

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('does not ask for the review in between', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 5);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests.due).toBe(0);
  });

  it('leaves a guest who joined through a partner code on the old schedule', async () => {
    const scope = await restaurantWithProgramme();
    const partner = await makePartner(scope.rest.id);
    await redeemedGuest(scope, 2, { partnerId: partner.id });

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('leaves every guest on the old schedule while the programme is off', async () => {
    const scope = await restaurantWithProgramme({ programme: { status: 'draft' } });
    await redeemedGuest(scope, 2);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('leaves every guest on the old schedule at a restaurant with no programme', async () => {
    const scope = await restaurantWithProgramme({ programme: false });
    await redeemedGuest(scope, 2);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('still invites at a restaurant with no review link', async () => {
    const scope = await restaurantWithProgramme({ rest: { googleReviewUrl: null } });
    await redeemedGuest(scope, 2);

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ due: 1, sent: 1 });
    expect(reviewRequests.due).toBe(0);
  });

  it('invites a referred friend too, so the programme chains', async () => {
    const scope = await restaurantWithProgramme();
    const referrer = await makeCustomer(scope.rest.id);
    const { cust: friend } = await redeemedGuest(scope, 2, {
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
    await redeemedGuest(scope, 2);

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
  });

  it('skips demo and paused restaurants', async () => {
    const demo = await restaurantWithProgramme({ rest: { isDemo: true } });
    await redeemedGuest(demo, 2);
    const paused = await restaurantWithProgramme({ rest: { pausedAt: new Date() } });
    await redeemedGuest(paused, 2);

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
  });

  it('texts the invite when the programme sends on both channels', async () => {
    const scope = await restaurantWithProgramme({ programme: { channels: 'both' } });
    const { cust } = await redeemedGuest(scope, 2, { smsConsentAt: new Date() });

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ sent: 1, sentSms: 1 });
    const { sendSms } = await smsSpy();
    const body = sendSms.mock.calls[0][1].body;
    expect(body).toContain(`${ORIGIN}/r/${cust.referralCode}`);
    expect(body).toContain('Reply STOP to opt out');
  });

  it('does not text the invite while the programme is email only', async () => {
    const scope = await restaurantWithProgramme({ programme: { channels: 'email' } });
    await redeemedGuest(scope, 2, { smsConsentAt: new Date() });

    const { referralInvites } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ sent: 1, sentSms: 0 });
  });

  it('sends the invite once', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 2);

    await runSequence(ORIGIN, NOW);
    const again = await runSequence(ORIGIN, NOW);

    expect(again.referralInvites.due).toBe(0);
    expect(await sentTo()).toHaveLength(1);
  });
});

describe('switching the programme mid-window', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  async function setStatus(campaignId: string, status: string) {
    const db = await testDb();
    await db.update(campaign).set({ status }).where(eq(campaign.id, campaignId));
  }

  it('keeps the review a week out for a guest already invited, once switched off', async () => {
    const scope = await restaurantWithProgramme();
    const { off } = await redeemedGuest(scope, 2);
    await runSequence(ORIGIN, NOW);
    await setStatus(scope.referral!.id, 'draft');

    // Still day two: the invite went, so the review must not follow it within the hour.
    const sameDay = await runSequence(ORIGIN, NOW);
    expect(sameDay.reviewRequests.due).toBe(0);

    const weekOn = await runSequence(ORIGIN, new Date(NOW.getTime() + 6 * DAYS));
    expect(weekOn.reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect((await rowsFor(off.id)).map((r) => r.kind).sort()).toEqual([
      'referral-invite',
      'review-request'
    ]);
  });

  it('does not invite a guest the review request already reached, once switched on', async () => {
    const scope = await restaurantWithProgramme({ programme: { status: 'draft' } });
    await redeemedGuest(scope, 2);
    await runSequence(ORIGIN, NOW);
    await setStatus(scope.referral!.id, 'active');

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests.due).toBe(0);
    expect(await sentTo()).toHaveLength(1);
  });

  it('falls back to the early review when switched off before the invite went', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 2);
    await setStatus(scope.referral!.id, 'draft');

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites.due).toBe(0);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  it('counts a failed invite as an invite, so the review still waits', async () => {
    const scope = await restaurantWithProgramme();
    const { off } = await redeemedGuest(scope, 2);
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, error: 'bounced' });

    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(referralInvites).toMatchObject({ sent: 0, failed: 1 });
    expect(reviewRequests.due).toBe(0);
    const db = await testDb();
    const [row] = await db
      .select({ status: message.status })
      .from(message)
      .where(and(eq(message.offerId, off.id), eq(message.kind, 'referral-invite')));
    expect(row.status).toBe('failed');
  });
});

describe('referral age-out and order', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('counts an invite that left its window unsent', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 3 + 1 / 24);

    expect(await countAgedOut('referral-invite', NOW)).toBe(1);
    // That guest is not an aged-out review: theirs is a week away.
    expect(await countAgedOut('review-request', NOW)).toBe(0);
  });

  it('counts a deferred review that left the late window unsent', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 10 + 1 / 24);

    expect(await countAgedOut('review-request', NOW)).toBe(1);
  });

  it('still counts an early review at a restaurant with no programme', async () => {
    const scope = await restaurantWithProgramme({ programme: false });
    await redeemedGuest(scope, 3 + 1 / 24);

    expect(await countAgedOut('review-request', NOW)).toBe(1);
    expect(await countAgedOut('referral-invite', NOW)).toBe(0);
  });

  it('spends the run on invites before review requests', async () => {
    const scope = await restaurantWithProgramme();
    await redeemedGuest(scope, 2);
    const partner = await makePartner(scope.rest.id);
    await redeemedGuest(scope, 2, { partnerId: partner.id });

    // Room for exactly one email in the whole run.
    const { referralInvites, reviewRequests } = await runSequence(ORIGIN, NOW, { budgetUnits: 1 });

    expect(referralInvites.sent).toBe(1);
    expect(reviewRequests).toMatchObject({ sent: 0, stopped: true });
  });
});
