import { eq, sql } from 'drizzle-orm';
import { expect, onTestFinished, vi } from 'vitest';
import { test } from '../../../tests/support/test.ts';
import { listCampaigns } from '../campaigns.ts';
import { dashboardStats, reachableRestaurants } from '../dashboard.ts';
import { failedSendCounts, listFailedSends } from '../failed-sends.ts';
import { referralFunnel } from '../referral-rewards.ts';
import { runCounts } from '../runs.ts';
import { campaign, restaurant, user } from './schema.ts';
import { seed } from './seed.ts';

// The seed against the suite's database: the locks and CHECKs accept every row, and the
// screens' own queries find each story.

test('a seed in the first hours of a UTC day writes nothing after now', async ({ db }) => {
  const now = new Date('2026-12-10T00:30:00Z');
  vi.useFakeTimers({ toFake: ['Date'], now });
  onTestFinished(() => void vi.useRealTimers());
  await seed(db);
  const [latest] = await db.execute<Record<string, string>>(
    sql`select
      (select max(created_at) from customer) as joined,
      (select max(greatest(issued_at, clicked_at, redeemed_at)) from offer) as offered,
      (select max(created_at) from message) as sent`,
    'objects',
  );
  for (const [what, at] of Object.entries(latest)) {
    expect(new Date(at).getTime(), what).toBeLessThan(now.getTime());
  }
  // The one date meant to be ahead.
  const [scheduled] = await db.select().from(campaign).where(eq(campaign.status, 'scheduled'));
  expect(scheduled.scheduledFor!.getTime()).toBeGreaterThan(now.getTime());
});

test('the seed writes every story once, and the screens’ queries find them', async ({ db }) => {
  expect(await seed(db)).toBe(true);
  expect(await seed(db)).toBe(false);

  const [owner] = await db.select().from(user).where(eq(user.email, 'owner@example.com'));
  const places = await reachableRestaurants({ ...owner, role: null });
  expect(places.map((p) => p.slug)).toEqual(['hearth-and-barley', 'juniper-noodle-bar']);
  const [main] = await db.select().from(restaurant).where(eq(restaurant.slug, 'hearth-and-barley'));
  const [small] = await db
    .select()
    .from(restaurant)
    .where(eq(restaurant.slug, 'juniper-noodle-bar'));
  expect([small.redemption, small.timezone]).toEqual(['in-store', 'America/Los_Angeles']);

  const stats = await dashboardStats(main);
  expect(stats.signups).toBeGreaterThan(150);
  expect(stats.used).toBeGreaterThan(0);
  expect(stats.reviews).toMatchObject({ start: 87, current: 130 });
  expect(stats.sources.map((s) => s.kind)).toEqual(
    expect.arrayContaining(['direct', 'referral', 'partner']),
  );
  expect((await dashboardStats(small)).redeemed).toBeGreaterThan(0);

  const funnel = await referralFunnel(main.id);
  expect(funnel.invited).toBeGreaterThan(0);
  expect(funnel.qualified).toBeGreaterThan(0);
  expect(funnel.rewarded).toBeGreaterThan(0);

  const kinds = await db.execute<{ kind: string }>(
    sql`select distinct kind from message where restaurant_id = ${main.id}`,
    'objects',
  );
  expect(kinds.map((k) => k.kind).sort()).toEqual([
    'birthday',
    'broadcast',
    'referral-invite',
    'referral-reward',
    'reminder',
    'review-request',
    'welcome',
  ]);

  const campaigns = await listCampaigns(main);
  const broadcasts = campaigns.filter((c) => c.type === 'broadcast').map((c) => c.status);
  expect(broadcasts.sort()).toEqual(['draft', 'scheduled', 'sent']);
  const [sent] = await db.select().from(campaign).where(eq(campaign.status, 'sent'));
  const runs = await db.execute<{ id: string }>(
    sql`select id from campaign_run where campaign_id = ${sent.id} and status = 'done'`,
    'objects',
  );
  const counts = (await runCounts(runs.map((r) => r.id))).get(runs[0].id);
  expect(counts?.sent).toBeGreaterThan(50);
  expect(counts?.failed).toBe(2);

  const failed = await listFailedSends(main.id);
  expect(failed.total).toBe(7);
  expect(await failedSendCounts()).toEqual(new Map([[main.id, 7]]));
});
