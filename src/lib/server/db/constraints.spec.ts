import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { makeCustomer, makeRestaurant } from '../../../tests/support/rows.ts';
import { test } from '../../../tests/support/test.ts';
import { db } from './index.ts';
import { campaign, campaignRun, message, offer, referralReward, type Campaign } from './schema.ts';

/**
 * The unique indexes are the app's concurrency locks: each claim is an insert that loses to
 * the first. These pin the locks that the sending code will lean on.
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
  const [welcome, birthday] = await db()
    .insert(campaign)
    .values([
      { restaurantId: place.id, type: 'welcome', name: 'Welcome' },
      { restaurantId: place.id, type: 'birthday', name: 'Birthday' },
    ])
    .returning();
  const guest = await makeCustomer(place);
  return { place, welcome, birthday, guest };
}

function issue(on: { place: { id: string }; guest: { id: string } }, from: Campaign, extra = {}) {
  return db()
    .insert(offer)
    .values({
      token: crypto.randomUUID(),
      restaurantId: on.place.id,
      customerId: on.guest.id,
      campaignId: from.id,
      ...extra,
    })
    .returning()
    .then(([row]) => row);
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
      const add = () => db().insert(campaign).values({ restaurantId: place.id, type, name: type });
      await add();
      expect(await broken(add())).toBe(`campaign_${type}_uq`);
    },
  );

  test('an automation cannot take a broadcast status', async ({ db: _db }) => {
    const { welcome } = await scene();
    const sent = db().update(campaign).set({ status: 'sent' }).where(eq(campaign.id, welcome.id));
    expect(await broken(sent)).toBe('campaign_status_valid');
  });

  test('one live run per campaign and one birthday run per local day', async ({ db: _db }) => {
    const { birthday } = await scene();
    await db().insert(campaignRun).values({ campaignId: birthday.id, localDate: '2026-12-06' });
    const live = db().insert(campaignRun).values({ campaignId: birthday.id });
    expect(await broken(live)).toBe('campaign_run_live_uq');
    await db().update(campaignRun).set({ status: 'done' });
    const sameDay = db()
      .insert(campaignRun)
      .values({ campaignId: birthday.id, localDate: '2026-12-06' });
    expect(await broken(sameDay)).toBe('campaign_run_day_uq');
  });
});

describe('offers', () => {
  test('one welcome offer per guest', async ({ db: _db }) => {
    const s = await scene();
    await issue(s, s.welcome);
    expect(await broken(issue(s, s.welcome))).toBe('offer_customer_send_uq');
  });

  test('one offer per guest per run, and only from that run’s campaign', async ({ db: _db }) => {
    const s = await scene();
    const [run] = await db().insert(campaignRun).values({ campaignId: s.birthday.id }).returning();
    await issue(s, s.birthday, { runId: run.id });
    expect(await broken(issue(s, s.birthday, { runId: run.id }))).toBe('offer_customer_send_uq');
    const other = { place: s.place, guest: await makeCustomer(s.place) };
    expect(await broken(issue(other, s.welcome, { runId: run.id }))).toBe('offer_run_campaign_fk');
  });

  test('a referrer earns one offer per friend, never two for the same friend', async ({
    db: _db,
  }) => {
    const s = await scene();
    const [referral] = await db()
      .insert(campaign)
      .values({ restaurantId: s.place.id, type: 'referral', name: 'Referral' })
      .returning();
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
    for (const { id } of rewards) await issue(s, referral, { rewardId: id });
    expect(await broken(reward(first.id))).toBe('referral_reward_friend_uq');
    expect(await broken(issue(s, referral, { rewardId: rewards[0].id }))).toBe(
      'offer_customer_send_uq',
    );
  });
});

describe('messages', () => {
  test('a follow-up is claimed once per offer and channel; the welcome is exempt', async ({
    db: _db,
  }) => {
    const s = await scene();
    const welcomeOffer = await issue(s, s.welcome);
    const send = (kind: 'welcome' | 'reminder', channel: 'email' | 'sms' = 'email') =>
      db().insert(message).values({
        restaurantId: s.place.id,
        customerId: s.guest.id,
        offerId: welcomeOffer.id,
        campaignId: s.welcome.id,
        channel,
        kind,
        recipient: s.guest.email,
        status: 'pending',
      });
    await send('welcome');
    await expect(send('welcome')).resolves.toBeDefined();
    await send('reminder');
    await expect(send('reminder', 'sms')).resolves.toBeDefined();
    expect(await broken(send('reminder'))).toBe('message_offer_claim_uq');
  });

  test('a run reaches a guest once per channel', async ({ db: _db }) => {
    const s = await scene();
    const [run] = await db().insert(campaignRun).values({ campaignId: s.birthday.id }).returning();
    const send = () =>
      db().insert(message).values({
        restaurantId: s.place.id,
        customerId: s.guest.id,
        campaignId: s.birthday.id,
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
