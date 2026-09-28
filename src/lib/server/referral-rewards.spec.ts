import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { ago, DAY, ORIGIN } from '../../tests/support/clock';
import { findRow, messagesFor, testDb } from '../../tests/support/db';
import { lastEmail } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit } from '../../tests/support/rate-limit';
import { makeProgramme } from '../../tests/support/scenes';
import { makeCustomer, makeRun } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { campaign, campaignRun, offer } from './db/schema';
import { claimRewardRun, rewardRunKey } from './referral-rewards';
import { runSequence } from './sequence';

/**
 * Paying the referrer when a friend uses their welcome gift, on the hourly
 * pass. What counts as using a gift is use-rule.spec's; which channels the
 * reward goes out on, eligibility.spec's; its share of the pass, sequence.spec's.
 */

// 8am in New York, before INVITE_HOURS open: a friend's own referral invite is
// held, so the only sends a pass makes are the rewards and reminders under test.
const NOW = new Date('2026-07-22T12:00:00Z');
const run = (now = NOW) => runSequence(ORIGIN, now);

type Programme = Awaited<ReturnType<typeof makeProgramme>>;

async function rewardOffers(p: Programme) {
  const db = await testDb();
  return db.select().from(offer).where(eq(offer.campaignId, p.referral.id));
}

describe('referral rewards', () => {
  test('issues the referrer one reward, as a finished run of one keyed on the friend', async ({
    email: _email
  }) => {
    const p = await makeProgramme({ now: NOW });
    const { friend } = await p.friendOf();

    const { rewards } = await run();

    expect(rewards).toMatchObject({ due: 1, issued: 1, sent: 1, errors: 0 });
    const [reward] = await rewardOffers(p);
    expect(reward.customerId).toBe(p.referrer.id);
    expect(await findRow(campaignRun, reward.runId!)).toMatchObject({
      status: 'done',
      runKey: rewardRunKey(p.referrer.id, friend.id),
      plannedRecipients: 1
    });
    expect(await messagesFor({ offerId: reward.id })).toMatchObject([
      { kind: 'initial', campaignId: p.referral.id, runId: reward.runId, status: 'sent' }
    ]);
  });

  test('names the friend by first name and links the reward', async ({ email: _email }) => {
    const p = await makeProgramme({ now: NOW });
    await p.friendOf();

    await run();

    const [reward] = await rewardOffers(p);
    const mail = await lastEmail();
    expect(mail.to).toBe(p.referrer.email);
    expect(mail.text).toContain('Alex');
    expect(mail.text).not.toContain('Alex Friend');
    expect(mail.text).toContain(`${ORIGIN}/go/${reward.token}`);
    expect(mail.text).toContain(p.template.description);
  });

  test('pays once per friend, and nothing more on the next tick', async ({ email }) => {
    const p = await makeProgramme({ now: NOW });
    await p.friendOf();
    await p.friendOf();

    expect((await run()).rewards).toMatchObject({ issued: 2, sent: 2 });
    expect((await run()).rewards).toMatchObject({ due: 0, issued: 0 });
    expect(await rewardOffers(p)).toHaveLength(2);
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  test('stops at the cap, and a capped friend is not picked up later', async ({
    email: _email
  }) => {
    const p = await makeProgramme({ referral: { rewardCap: 1 }, now: NOW });
    await p.friendOf();
    await p.friendOf();

    expect((await run()).rewards.issued).toBe(1);
    expect((await run()).rewards.due).toBe(0);
    expect(await rewardOffers(p)).toHaveLength(1);
  });

  test('finishes a reward whose run was taken but never sent', async ({ email: _email }) => {
    // The crash: a tick claimed the run and died before the offer.
    const p = await makeProgramme({ now: NOW });
    const { friend } = await p.friendOf();
    await claimRewardRun({
      campaignId: p.referral.id,
      referrerId: p.referrer.id,
      friendId: friend.id
    });

    expect((await run()).rewards).toMatchObject({ due: 1, issued: 0, sent: 1 });
    expect(await rewardOffers(p)).toHaveLength(1);
  });

  test('catches up inside the lookback when the programme comes back, never past it', async ({
    db
  }) => {
    // The reward is a promise already made: a fortnight switched off is owed on return.
    const p = await makeProgramme({ referral: { status: 'draft' }, now: NOW });
    await p.friendOf({ redeemedAt: ago(12 * DAY, NOW) });
    await p.friendOf({ redeemedAt: ago(31 * DAY, NOW) });
    expect((await run()).rewards.due).toBe(0);

    await db.update(campaign).set({ status: 'active' }).where(eq(campaign.id, p.referral.id));

    expect((await run()).rewards).toMatchObject({ due: 1, issued: 1, sent: 1 });
  });

  test('spends no slot on a referrer it cannot reach', async ({ db }) => {
    // Not selected at all, so no run holds one of their capped rewards.
    const p = await makeProgramme({ referrer: { emailOptedOutAt: new Date() }, now: NOW });
    await p.friendOf();

    expect((await run()).rewards.due).toBe(0);
    expect(await db.select().from(campaignRun)).toEqual([]);
  });

  test('waits a pass for a text the day’s budget refused, on the reward already issued', async ({
    db
  }) => {
    const p = await makeProgramme({
      referral: { channels: 'sms' },
      referrer: { smsConsentAt: new Date() },
      now: NOW
    });
    await p.friendOf();
    await exhaustRateLimit('sms:global');

    expect((await run()).rewards).toMatchObject({ issued: 1, sentSms: 0 });

    await clearRateLimit('sms:global');
    expect((await run()).rewards).toMatchObject({ due: 1, issued: 0, sentSms: 1 });
    expect(await rewardOffers(p)).toHaveLength(1);
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  test('reminds of an unused reward, and asks for neither a review nor a referral about it', async ({
    db
  }) => {
    const p = await makeProgramme({ now: NOW });
    await p.friendOf({ redeemedAt: ago(6 * DAY, NOW) });
    await run(ago(5.5 * DAY, NOW));
    const [reward] = await rewardOffers(p);
    // Five days after issue: inside the reminder window. `issued_at` is SQL
    // `now()`, so the row is moved rather than the clock.
    await db
      .update(offer)
      .set({ issuedAt: ago(5 * DAY, NOW) })
      .where(eq(offer.id, reward.id));

    expect((await run()).reminders.sent).toBe(1);
    const kinds = (await messagesFor({ offerId: reward.id })).map((row) => row.kind);
    expect(kinds.sort()).toEqual(['initial', 'reminder']);
  });
});

describe('claimRewardRun', () => {
  test('gives one run to two claims for the same friend at once', async ({ db }) => {
    // Both look first and find nothing; `campaign_run_key_uq` decides, and the loser adopts.
    const p = await makeProgramme({ now: NOW });
    const { friend } = await p.friendOf();
    const args = { campaignId: p.referral.id, referrerId: p.referrer.id, friendId: friend.id };

    const [one, two] = await Promise.all([claimRewardRun(args), claimRewardRun(args)]);

    expect([one?.created, two?.created].sort()).toEqual([false, true]);
    expect(one?.id).toBe(two?.id);
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  test('lets only one of two claims at once take the last slot under the cap', async ({ db }) => {
    // The cap is counted inside the claiming statement, not read beforehand.
    const p = await makeProgramme({ referral: { rewardCap: 1 }, now: NOW });
    const { friend: first } = await p.friendOf();
    const { friend: second } = await p.friendOf();
    const claim = (friendId: string) =>
      claimRewardRun({ campaignId: p.referral.id, referrerId: p.referrer.id, friendId });

    const claims = await Promise.all([claim(first.id), claim(second.id)]);

    expect(claims.filter((c) => c?.created)).toHaveLength(1);
    expect(claims.filter((c) => c === null)).toHaveLength(1);
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  test('reads a missing cap as five', async ({ db: _db }) => {
    const p = await makeProgramme({ referral: { rewardCap: null }, now: NOW });
    // Four rewards already paid, to friends the claim never looks at.
    for (let i = 0; i < 4; i++) {
      await makeRun(p.referral.id, {
        status: 'done',
        runKey: rewardRunKey(p.referrer.id, crypto.randomUUID())
      });
    }
    const claim = async () =>
      claimRewardRun({
        campaignId: p.referral.id,
        referrerId: p.referrer.id,
        friendId: (await makeCustomer(p.rest.id)).id
      });

    expect(await claim()).toMatchObject({ created: true });
    expect(await claim()).toBeNull();
  });
});
