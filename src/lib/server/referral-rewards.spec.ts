import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { DAY_MS as DAY, HOUR_MS as HOUR } from '#lib/wall-clock.js';
import {
  makeCampaign,
  makeCustomer,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import {
  customer,
  message,
  offer,
  referralReward,
  type Customer,
  type Restaurant,
} from './db/schema.ts';
import { claimReward, dueRewards, referralFunnel } from './referral-rewards.ts';
import { runFollowUps } from './sequence.ts';

// Paying the referrer once a referred friend uses their welcome gift.

// 8am in New York: before the invite's hours, so a friend's own invite never joins the sends.
const NOW = new Date('2026-07-22T12:00:00Z');
const ORIGIN = 'https://regulars.example';
const at = (ms: number) => new Date(NOW.getTime() - ms);
const run = () => runFollowUps({ now: NOW, origin: ORIGIN, deadline: Date.now() + 60_000 });

async function programme(
  values: Partial<Restaurant> = {},
  referral: { rewardCap?: number; status?: 'active' | 'draft' } = {},
) {
  const r = await makeRestaurant({ timezone: 'America/New_York', ...values });
  const welcome = await makeCampaign(r);
  const programme = await makeCampaign(r, { type: 'referral', status: 'active', ...referral });
  await makeTemplate(r, {
    campaignId: programme.id,
    description: '$5 off $15',
    promoCode: 'THANKS5',
  });
  const referrer = await makeCustomer(r, { name: 'Robin Referrer' });
  /** A friend of `by` who used their welcome gift as `stamps` say (a click two hours ago). */
  const friend = async (
    stamps: Partial<typeof offer.$inferInsert> = { clickedAt: at(2 * HOUR) },
    by: Customer = referrer,
  ) => {
    const f = await makeCustomer(r, { name: 'Alex Friend', referredByCustomerId: by.id });
    const o = await makeOffer(f, welcome, { issuedAt: at(DAY), ...stamps });
    await makeOfferItems(o, [{ description: 'A free tiramisu' }]);
    return f;
  };
  return { r, welcome, programme, referrer, friend };
}

const rewards = () => db().select().from(referralReward);

describe('referral rewards', () => {
  test('issue the referrer the programme’s gift and tell them, naming the friend', async ({
    email,
  }) => {
    const p = await programme();
    const f = await p.friend();

    expect(await run()).toMatchObject({ rewards: 1, sent: 1 });

    const [reward] = await rewards();
    expect(reward).toMatchObject({ referrerId: p.referrer.id, friendId: f.id });
    const [issued] = await db().select().from(offer).where(eq(offer.rewardId, reward.id));
    expect(issued).toMatchObject({ customerId: p.referrer.id, campaignId: p.programme.id });
    const [mail] = email.sendEmail.mock.calls[0];
    expect(mail.to).toBe(p.referrer.email);
    expect(mail.text).toContain('Alex');
    expect(mail.text).toContain('$5 off $15');
    expect(mail.text).toContain(`${ORIGIN}/go/${issued.token}`);
  });

  test.for([
    ['pay online for a click', 'online', { clickedAt: at(2 * HOUR) }, 1],
    ['not online for an in-store stamp', 'online', { redeemedAt: at(2 * HOUR) }, 0],
    ['pay in store for a redemption', 'in-store', { redeemedAt: at(2 * HOUR) }, 1],
    ['not in store for a click', 'in-store', { clickedAt: at(2 * HOUR) }, 0],
    ['pay for either door with both', 'both', { redeemedAt: at(2 * HOUR) }, 1],
    ['not before the friend uses the gift', 'both', {}, 0],
  ] as const)('follow the doors: %s', async ([, redemption, stamps, paid], { db: _db }) => {
    const p = await programme({ redemption });
    await p.friend(stamps);

    expect(await run()).toMatchObject({ rewards: paid });
  });

  test('pay once per friend, also when two callers select the same friend', async ({ email }) => {
    const p = await programme();
    await p.friend();
    // Both callers see the friend unpaid before either claims.
    const [[first], [second]] = [await dueRewards(NOW), await dueRewards(NOW)];

    expect(await claimReward(first)).not.toBeNull();
    expect(await claimReward(second)).toBeNull();
    expect(await rewards()).toHaveLength(1);

    // The claimed reward's message is still owed, and goes once.
    expect(await run()).toMatchObject({ rewards: 0, sent: 1 });
    expect(await run()).toMatchObject({ due: 0 });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('stop at the referrer’s cap', async ({ db: _db }) => {
    const p = await programme({}, { rewardCap: 1 });
    await p.friend();
    await p.friend();

    expect(await run()).toMatchObject({ rewards: 1 });
    expect(await run()).toMatchObject({ rewards: 0, due: 0 });
  });

  test('spend no slot on a referrer who cannot be reached', async ({ db: _db }) => {
    const p = await programme();
    const unreachable = await makeCustomer(p.r, { emailOptedOutAt: new Date() });
    await p.friend(undefined, unreachable);

    expect(await run()).toMatchObject({ rewards: 0, due: 0 });
    expect(await rewards()).toEqual([]);
  });

  test('pay for a use up to thirty days old, never older', async ({ db: _db }) => {
    const p = await programme();
    await p.friend({ clickedAt: at(29 * DAY) });
    await p.friend({ clickedAt: at(31 * DAY) });

    expect(await run()).toMatchObject({ rewards: 1 });
  });

  test.for([
    ['at the demo', async () => (await programme({ isDemo: true })).friend()],
    ['while the programme is off', async () => (await programme({}, { status: 'draft' })).friend()],
    [
      'for a guest credited to another restaurant’s referrer',
      async () => {
        const p = await programme();
        const elsewhere = await makeCustomer(await makeRestaurant());
        return p.friend(undefined, elsewhere);
      },
    ],
    [
      'for a guest credited to themselves',
      async () => {
        const p = await programme();
        const f = await p.friend();
        await db()
          .update(customer)
          .set({ referredByCustomerId: f.id })
          .where(eq(customer.id, f.id));
        return f;
      },
    ],
  ] as const)('pay nothing %s', async ([, made], { db: _db }) => {
    await made();

    expect(await run()).toMatchObject({ rewards: 0 });
    expect(await rewards()).toEqual([]);
  });
});

test('the funnel counts invited, joined, qualified and rewarded', async ({ db: _db }) => {
  const p = await programme();
  await p.friend();
  await p.friend({});
  await db().insert(message).values({
    restaurantId: p.r.id,
    customerId: p.referrer.id,
    campaignId: p.programme.id,
    channel: 'email',
    kind: 'referral-invite',
    recipient: p.referrer.email,
    status: 'sent',
  });
  await run();

  expect(await referralFunnel(p.r.id)).toEqual({
    invited: 1,
    joined: 2,
    qualified: 1,
    rewarded: 1,
  });
});
