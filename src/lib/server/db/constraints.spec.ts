import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeRun,
} from '../../../tests/support/rows.ts';
import { test } from '../../../tests/support/test.ts';
import { db } from './index.ts';
import { campaign, campaignRun, referralReward } from './schema.ts';

/**
 * The unique indexes are the app's concurrency locks: each claim is an insert that loses to
 * the first. These pin the locks that the sending code leans on.
 */

/** Resolves to the name of the constraint the write broke. */
async function broken(write: Promise<unknown>): Promise<string | undefined> {
  const failure = await write.then(
    () => undefined,
    (e: { cause?: { constraint?: string } }) => e,
  );
  expect(failure, 'the write should have been refused').toBeDefined();
  return failure?.cause?.constraint;
}

async function scene() {
  const place = await makeRestaurant();
  const welcome = await makeCampaign(place);
  const birthday = await makeCampaign(place, { type: 'birthday' });
  const guest = await makeCustomer(place);
  return { place, welcome, birthday, guest };
}

describe('guests', () => {
  test('one guest per email in a restaurant, the same email elsewhere', async ({ db: _db }) => {
    const { place, guest } = await scene();
    expect(await broken(makeCustomer(place, { email: guest.email }))).toBe(
      'customer_restaurant_email_uq',
    );
    await expect(
      makeCustomer(await makeRestaurant(), { email: guest.email }),
    ).resolves.toBeDefined();
  });

  test('a birthday is a whole real date or nothing', async ({ db: _db }) => {
    const { place } = await scene();
    const half = makeCustomer(place, { birthdayMonth: 3 });
    expect(await broken(half)).toBe('customer_birthday_valid');
    const impossible = makeCustomer(place, { birthdayMonth: 2, birthdayDay: 30 });
    expect(await broken(impossible)).toBe('customer_birthday_valid');
  });
});

describe('campaigns', () => {
  test.for(['welcome', 'birthday', 'referral'] as const)(
    'one %s campaign per restaurant',
    async (type, { db: _db }) => {
      const place = await makeRestaurant();
      await makeCampaign(place, { type });
      expect(await broken(makeCampaign(place, { type }))).toBe(`campaign_${type}_uq`);
    },
  );

  test('an automation cannot take a broadcast status', async ({ db: _db }) => {
    const { welcome } = await scene();
    const sent = db().update(campaign).set({ status: 'sent' }).where(eq(campaign.id, welcome.id));
    expect(await broken(sent)).toBe('campaign_status_valid');
  });

  test('one live run per campaign and one birthday run per local day', async ({ db: _db }) => {
    const { birthday } = await scene();
    await makeRun(birthday, { localDate: '2026-12-06' });
    expect(await broken(makeRun(birthday))).toBe('campaign_run_live_uq');
    await db().update(campaignRun).set({ status: 'done' });
    const sameDay = makeRun(birthday, { localDate: '2026-12-06' });
    expect(await broken(sameDay)).toBe('campaign_run_day_uq');
  });
});

describe('offers', () => {
  test('one welcome offer per guest', async ({ db: _db }) => {
    const s = await scene();
    await makeOffer(s.guest, s.welcome);
    expect(await broken(makeOffer(s.guest, s.welcome))).toBe('offer_customer_send_uq');
  });

  test('one offer per guest per run, and only from that run’s campaign', async ({ db: _db }) => {
    const s = await scene();
    const runId = (await makeRun(s.birthday)).id;
    await makeOffer(s.guest, s.birthday, { runId });
    expect(await broken(makeOffer(s.guest, s.birthday, { runId }))).toBe('offer_customer_send_uq');
    const other = await makeCustomer(s.place);
    expect(await broken(makeOffer(other, s.welcome, { runId }))).toBe('offer_run_campaign_fk');
  });

  test('a referrer earns one offer per friend, never two for the same friend', async ({
    db: _db,
  }) => {
    const s = await scene();
    const referral = await makeCampaign(s.place, { type: 'referral' });
    const reward = (friendId: string) =>
      db()
        .insert(referralReward)
        .values({
          restaurantId: s.place.id,
          campaignId: referral.id,
          referrerId: s.guest.id,
          friendId,
        })
        .returning()
        .then(([row]) => row);
    const [first, second] = [await makeCustomer(s.place), await makeCustomer(s.place)];
    const rewards = [await reward(first.id), await reward(second.id)];
    for (const { id } of rewards) await makeOffer(s.guest, referral, { rewardId: id });
    expect(await broken(reward(first.id))).toBe('referral_reward_friend_uq');
    expect(await broken(makeOffer(s.guest, referral, { rewardId: rewards[0].id }))).toBe(
      'offer_customer_send_uq',
    );
  });
});

describe('messages', () => {
  test('a follow-up is claimed once per offer and channel; the welcome is exempt', async ({
    db: _db,
  }) => {
    const s = await scene();
    const offerId = (await makeOffer(s.guest, s.welcome)).id;
    const send = (kind: 'welcome' | 'reminder', channel: 'email' | 'sms' = 'email') =>
      makeMessage(s.guest, s.welcome, { offerId, kind, channel, status: 'pending' });
    await send('welcome');
    await expect(send('welcome')).resolves.toBeDefined();
    await send('reminder');
    await expect(send('reminder', 'sms')).resolves.toBeDefined();
    expect(await broken(send('reminder'))).toBe('message_offer_claim_uq');
  });

  test('a run reaches a guest once per channel', async ({ db: _db }) => {
    const s = await scene();
    const run = await makeRun(s.birthday);
    const send = () =>
      makeMessage(s.guest, s.birthday, {
        runId: run.id,
        channel: 'sms',
        kind: 'birthday',
        recipient: s.guest.phone,
        status: 'pending',
      });
    await send();
    expect(await broken(send())).toBe('message_run_claim_uq');
  });
});
