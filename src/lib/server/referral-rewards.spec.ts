import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { virtuallyPaced } from '../../tests/support/pacing';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit } from '../../tests/support/rate-limit';
import {
  makeCustomer,
  makeOffer,
  makeReferral,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { campaign, campaignRun, customer, message, offer, offerItem } from './db/schema';
import { SEQUENCE_GAP_MS } from './delivery';
import { claimRewardRun, rewardRunKey } from './referral-rewards';
import { runSequence } from './sequence';

const ORIGIN = 'https://test.local';
const NOW = new Date('2026-07-22T12:00:00Z');
const DAYS = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAYS);

async function programme(
  opts: {
    rest?: Parameters<typeof makeRestaurant>[0];
    referral?: Parameters<typeof makeReferral>[1];
  } = {}
) {
  // In-store unless told otherwise, so a redemption is what counts.
  const rest = await makeRestaurant({ redemption: 'in-store', ...opts.rest });
  const { campaign: welcome } = await makeWelcome(rest.id);
  const { campaign: referral, template } = await makeReferral(rest.id, opts.referral);
  const referrer = await makeCustomer(rest.id, { name: 'Rita Referrer' });
  return { rest, welcome, referral, template, referrer };
}

type Scope = Awaited<ReturnType<typeof programme>>;

/** A friend who joined through the referrer's link, with their welcome offer in the given state. */
async function friendOf(
  scope: Scope,
  offerOver: Parameters<typeof makeOffer>[1] = { redeemedAt: ago(0.5) },
  custOver: Parameters<typeof makeCustomer>[1] = {}
) {
  const friend = await makeCustomer(scope.rest.id, {
    name: 'Alex Friend',
    referredByCustomerId: scope.referrer.id,
    ...custOver
  });
  await makeOffer(
    { restaurantId: scope.rest.id, customerId: friend.id, campaignId: scope.welcome.id },
    { issuedAt: ago(3), ...offerOver }
  );
  return friend;
}

async function rewardOffers(scope: Scope) {
  const db = await testDb();
  return db
    .select({ id: offer.id, customerId: offer.customerId, runId: offer.runId })
    .from(offer)
    .where(eq(offer.campaignId, scope.referral.id));
}

describe('referral rewards', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('issues the referrer one reward when a friend uses their welcome gift', async () => {
    const scope = await programme();
    const friend = await friendOf(scope);

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards).toMatchObject({ due: 1, issued: 1, sent: 1, failed: 0, errors: 0 });
    const offers = await rewardOffers(scope);
    expect(offers).toHaveLength(1);
    expect(offers[0].customerId).toBe(scope.referrer.id);

    const db = await testDb();
    const [run] = await db.select().from(campaignRun).where(eq(campaignRun.id, offers[0].runId!));
    expect(run).toMatchObject({
      status: 'done',
      runKey: rewardRunKey(scope.referrer.id, friend.id),
      plannedRecipients: 1
    });
    const [item] = await db.select().from(offerItem).where(eq(offerItem.offerId, offers[0].id));
    expect(item.description).toBe('$5 off $15');
  });

  it('names the friend and links the reward in the mail', async () => {
    const scope = await programme();
    await friendOf(scope);

    await runSequence(ORIGIN, NOW);

    expect(await sentTo()).toEqual([scope.referrer.email]);
    const { sendEmail } = await emailSpy();
    const mail = sendEmail.mock.calls[0][1];
    expect(mail.text).toContain('Alex joined');
    expect(mail.text).not.toContain('Alex Friend');
    expect(mail.text).toContain(`${ORIGIN}/go/`);
    expect(mail.text).toContain('$5 off $15');
  });

  it('does nothing on the next tick', async () => {
    const scope = await programme();
    await friendOf(scope);

    await runSequence(ORIGIN, NOW);
    const again = await runSequence(ORIGIN, NOW);

    expect(again.rewards).toMatchObject({ due: 0, issued: 0, sent: 0 });
    expect(await rewardOffers(scope)).toHaveLength(1);
    expect(await sentTo()).toHaveLength(1);
  });

  it('pays once per friend, and again for the next friend', async () => {
    const scope = await programme();
    await friendOf(scope);
    await friendOf(scope);

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards).toMatchObject({ issued: 2, sent: 2 });
    expect(await rewardOffers(scope)).toHaveLength(2);
  });

  it('stops at the cap', async () => {
    const scope = await programme({ referral: { rewardCap: 2 } });
    await friendOf(scope);
    await friendOf(scope);
    await friendOf(scope);

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards.issued).toBe(2);
    expect(await rewardOffers(scope)).toHaveLength(2);
    // And stays there: the third friend is not picked up later either.
    const again = await runSequence(ORIGIN, NOW);
    expect(again.rewards.due).toBe(0);
  });

  it('reads a missing cap as five', async () => {
    const scope = await programme({ referral: { rewardCap: null } });
    for (let i = 0; i < 6; i++) await friendOf(scope);

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards.issued).toBe(5);
  });

  it('gives one run to two claims for the same friend', async () => {
    const scope = await programme();
    const friend = await friendOf(scope);
    const args = {
      campaignId: scope.referral.id,
      referrerId: scope.referrer.id,
      friendId: friend.id
    };

    const first = await claimRewardRun(args);
    const second = await claimRewardRun(args);

    expect(first).toMatchObject({ created: true });
    expect(second).toEqual({ id: first!.id, created: false });
  });

  it('refuses a claim at the cap', async () => {
    const scope = await programme({ referral: { rewardCap: 1 } });
    const one = await friendOf(scope);
    const two = await friendOf(scope);
    const claim = (friendId: string) =>
      claimRewardRun({ campaignId: scope.referral.id, referrerId: scope.referrer.id, friendId });

    expect(await claim(one.id)).toMatchObject({ created: true });
    expect(await claim(two.id)).toBeNull();
  });

  it('finishes a reward whose run was taken but never sent', async () => {
    const scope = await programme();
    const friend = await friendOf(scope);
    // The crash: a tick claimed the run and died before the offer.
    await claimRewardRun({
      campaignId: scope.referral.id,
      referrerId: scope.referrer.id,
      friendId: friend.id
    });

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards).toMatchObject({ due: 1, issued: 0, sent: 1 });
    expect(await rewardOffers(scope)).toHaveLength(1);
  });

  describe('what counts as using the gift', () => {
    it('counts a click at an online-only restaurant', async () => {
      const scope = await programme({ rest: { redemption: 'online' } });
      await friendOf(scope, { clickedAt: ago(0.5) });
      expect((await runSequence(ORIGIN, NOW)).rewards.issued).toBe(1);
    });

    it('does not count a click alone at an in-store restaurant', async () => {
      const scope = await programme({ rest: { redemption: 'in-store' } });
      await friendOf(scope, { clickedAt: ago(0.5) });
      expect((await runSequence(ORIGIN, NOW)).rewards.due).toBe(0);
    });

    it('counts either door where both are open', async () => {
      const scope = await programme({ rest: { redemption: 'both' } });
      await friendOf(scope, { clickedAt: ago(0.5) });
      await friendOf(scope, { redeemedAt: ago(0.5) });
      expect((await runSequence(ORIGIN, NOW)).rewards.issued).toBe(2);
    });

    it('does not count a gift nobody has used', async () => {
      const scope = await programme();
      await friendOf(scope, {});
      expect((await runSequence(ORIGIN, NOW)).rewards.due).toBe(0);
    });
  });

  it('pays nothing at a paused or demo restaurant, or with the programme off', async () => {
    for (const opts of [
      { rest: { pausedAt: new Date() } },
      { rest: { isDemo: true } },
      { referral: { status: 'draft' } }
    ]) {
      await friendOf(await programme(opts));
    }

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards.due).toBe(0);
  });

  it('catches up when the programme comes back inside the lookback', async () => {
    const scope = await programme({ referral: { status: 'draft' } });
    await friendOf(scope, { redeemedAt: ago(12) });
    expect((await runSequence(ORIGIN, NOW)).rewards.due).toBe(0);

    const db = await testDb();
    await db.update(campaign).set({ status: 'active' }).where(eq(campaign.id, scope.referral.id));

    expect((await runSequence(ORIGIN, NOW)).rewards).toMatchObject({ issued: 1, sent: 1 });
  });

  it('does not reach back past the lookback', async () => {
    const scope = await programme();
    await friendOf(scope, { redeemedAt: ago(31) });
    expect((await runSequence(ORIGIN, NOW)).rewards.due).toBe(0);
  });

  it('spends no slot on a referrer it cannot reach', async () => {
    const scope = await programme();
    const db = await testDb();
    await db
      .update(customer)
      .set({ emailOptedOutAt: new Date() })
      .where(eq(customer.id, scope.referrer.id));
    await friendOf(scope);

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards.due).toBe(0);
    expect(await db.select().from(campaignRun)).toHaveLength(0);
  });

  it('texts a referrer who opted out of email but into texts', async () => {
    const scope = await programme({ referral: { channels: 'both' } });
    const db = await testDb();
    await db
      .update(customer)
      .set({ emailOptedOutAt: new Date(), smsConsentAt: new Date() })
      .where(eq(customer.id, scope.referrer.id));
    await friendOf(scope);

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards).toMatchObject({ issued: 1, sent: 0, sentSms: 1 });
    const { sendSms } = await smsSpy();
    const body = sendSms.mock.calls[0][1].body;
    expect(body).toContain('Alex used their gift');
    expect(body).toContain(`${ORIGIN}/go/`);
    expect(body).toContain('Reply STOP to opt out');
  });

  it('waits a pass for a text the day’s budget refused, on the reward already issued', async () => {
    const scope = await programme({ referral: { channels: 'sms' } });
    const db = await testDb();
    await db
      .update(customer)
      .set({ smsConsentAt: new Date() })
      .where(eq(customer.id, scope.referrer.id));
    await friendOf(scope);
    await exhaustRateLimit('sms:global');

    const first = await runSequence(ORIGIN, NOW);
    expect(first.rewards).toMatchObject({ issued: 1, sentSms: 0 });

    await clearRateLimit('sms:global');
    const second = await runSequence(ORIGIN, NOW);
    expect(second.rewards).toMatchObject({ due: 1, issued: 0, sentSms: 1 });
    expect(await rewardOffers(scope)).toHaveLength(1);
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  it('takes at most a quarter of the pass, paced like every other send', async () => {
    // Eight sends' worth of clock: the rewards' quarter is two sends, and the
    // third friend's run is not even taken. The reminders behind get the rest.
    virtuallyPaced();
    const scope = await programme();
    for (let i = 0; i < 3; i++) await friendOf(scope);
    const reminded = await makeCustomer(scope.rest.id);
    await makeOffer(
      { restaurantId: scope.rest.id, customerId: reminded.id, campaignId: scope.welcome.id },
      { issuedAt: ago(4.5) }
    );

    const { rewards, reminders } = await runSequence(ORIGIN, NOW, {
      deadlineMs: 8 * SEQUENCE_GAP_MS
    });

    expect(rewards).toMatchObject({ issued: 2, sent: 2, stopped: true });
    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(2);
    expect(reminders.sent).toBe(1);
  });

  it('records a STOP it learns of as skipped, not failed', async () => {
    const scope = await programme({ referral: { channels: 'sms' } });
    const db = await testDb();
    await db
      .update(customer)
      .set({ smsConsentAt: new Date() })
      .where(eq(customer.id, scope.referrer.id));
    await friendOf(scope);
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValueOnce({ ok: false, code: 21610, error: 'unsubscribed' });

    const { rewards } = await runSequence(ORIGIN, NOW);

    expect(rewards).toMatchObject({ sentSms: 0, failedSms: 0 });
    const [row] = await db
      .select({ status: message.status })
      .from(message)
      .where(and(eq(message.campaignId, scope.referral.id), eq(message.channel, 'sms')));
    expect(row.status).toBe('skipped');
  });

  it('reminds of an unused reward, and asks for neither a review nor a referral about it', async () => {
    const scope = await programme();
    await friendOf(scope, { redeemedAt: ago(6) });
    await runSequence(ORIGIN, ago(5.5));
    const [reward] = await rewardOffers(scope);

    // Five days after the reward was issued: inside the reminder window. The
    // offer's `issued_at` is SQL `now()`, so it is moved rather than the clock.
    const db = await testDb();
    await db
      .update(offer)
      .set({ issuedAt: ago(5) })
      .where(eq(offer.id, reward.id));
    const later = await runSequence(ORIGIN, NOW);

    expect(later.reminders.sent).toBeGreaterThanOrEqual(1);
    const kinds = await db
      .select({ kind: message.kind })
      .from(message)
      .where(eq(message.offerId, reward.id));
    expect(kinds.map((k) => k.kind).sort()).toEqual(['initial', 'reminder']);
  });
});
