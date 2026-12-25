import { asc, eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import type { RestaurantInput } from '#lib/validation.js';
import { makeMember, makeRestaurant, makeUser } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { ensureAutomations } from './automations.ts';
import { getUpload } from './uploads.ts';
import { campaign, offerTemplate, restaurant } from './db/schema.ts';
import {
  createRestaurant,
  restaurantCards,
  setPaused,
  setupGaps,
  updateRestaurant,
} from './restaurants.ts';

const input = (values: Partial<RestaurantInput> = {}): RestaurantInput => ({
  name: 'Luigi’s',
  slug: 'luigis',
  timezone: 'America/New_York',
  address: '',
  googlePlaceId: '',
  googleReviewUrl: '',
  redemption: 'online',
  orderingUrl: 'https://order.example.com',
  orderingPhone: '',
  offerDescription: 'A free tiramisù',
  welcomePromoCode: 'tiramisu',
  contactEmail: '',
  ...values,
});

// The eight bytes every PNG starts with: logos are known by their bytes.
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = () => new File([PNG_SIGNATURE], 'logo.png', { type: 'image/png' });

describe('createRestaurant', () => {
  test('creates the restaurant with its three automations in their opening states', async ({
    db,
  }) => {
    const outcome = await createRestaurant(input());
    if (!('id' in outcome)) throw new Error(JSON.stringify(outcome));
    const rows = await db
      .select({
        type: campaign.type,
        status: campaign.status,
        cap: campaign.rewardCap,
        gift: offerTemplate.description,
        code: offerTemplate.promoCode,
      })
      .from(campaign)
      .innerJoin(offerTemplate, eq(offerTemplate.campaignId, campaign.id))
      .where(eq(campaign.restaurantId, outcome.id))
      .orderBy(asc(campaign.type));
    expect(rows).toEqual([
      { type: 'birthday', status: 'active', cap: null, gift: 'A free tiramisù', code: null },
      { type: 'referral', status: 'draft', cap: 5, gift: '$5 off $15', code: null },
      { type: 'welcome', status: 'active', cap: null, gift: 'A free tiramisù', code: 'TIRAMISU' },
    ]);

    // Running it again makes nothing new.
    await ensureAutomations(outcome.id);
    expect(await db.$count(campaign, eq(campaign.restaurantId, outcome.id))).toBe(3);
  });

  test.for([
    ['online with neither site nor phone', { orderingUrl: '' }, 'orderingUrl'],
    ['a reserved slug', { slug: 'admin' }, 'slug'],
    ['a slug of the wrong shape', { slug: 'Luigi’s!' }, 'slug'],
  ] as const)('refuses %s on its field', async ([, values, field], { db: _db }) => {
    const outcome = await createRestaurant(input(values));
    expect(outcome).toMatchObject({ problems: [[field, expect.any(String)]] });
  });

  test('takes a phone alone as the online door', async ({ db: _db }) => {
    const outcome = await createRestaurant(
      input({ orderingUrl: '', orderingPhone: '617 555 0100' }),
    );
    expect(outcome).toHaveProperty('id');
  });

  test('refuses a taken slug on the slug field and creates nothing', async ({ db }) => {
    await makeRestaurant({ slug: 'luigis' });
    expect(await createRestaurant(input())).toEqual({
      problems: [['slug', 'That signup URL is already taken. Choose another.']],
    });
    expect(await db.$count(campaign)).toBe(0);
  });

  test('stores the logo and refuses a file that is not an image', async ({ db }) => {
    const outcome = await createRestaurant(input(), png());
    if (!('id' in outcome)) throw new Error('not created');
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, outcome.id));
    expect(await getUpload(row.logoKey!)).not.toBeNull();

    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    expect(await createRestaurant(input({ slug: 'other' }), svg)).toMatchObject({
      problems: [['logo', expect.any(String)]],
    });
  });
});

test('updateRestaurant holds the online door to the same rule', async ({ db: _db }) => {
  const r = await makeRestaurant();
  const settings = { ...input({ orderingUrl: '' }) };
  expect(await updateRestaurant(r.id, settings)).toMatchObject({
    problems: [['orderingUrl', expect.any(String)]],
  });
  expect(await updateRestaurant(r.id, { ...settings, redemption: 'in-store' })).toEqual({
    saved: true,
  });
});

test('pausing keeps the instant it stopped, and resuming clears it', async ({ db }) => {
  const r = await makeRestaurant();
  const pausedAt = async () =>
    (await db.select().from(restaurant).where(eq(restaurant.id, r.id)))[0].pausedAt;
  await setPaused(r.id, true);
  const first = await pausedAt();
  await setPaused(r.id, true);
  expect(await pausedAt()).toEqual(first);
  await setPaused(r.id, false);
  expect(await pausedAt()).toBeNull();
});

describe('setup gaps', () => {
  test('the demo has none to show, and an owner settles one', async ({ db: _db }) => {
    const demo = await makeRestaurant({ isDemo: true });
    expect(setupGaps(demo, false)).toBeNull();

    const r = await makeRestaurant({ redemption: 'in-store' });
    const missing = (owner: boolean) =>
      setupGaps(r, owner)!
        .filter((check) => check.missing)
        .map((check) => check.key);
    expect(missing(false)).toEqual(['address', 'review-link', 'contact-email', 'owner']);
    expect(missing(true)).not.toContain('owner');
  });

  test('the cards read memberships for the owner check', async ({ db: _db }) => {
    const r = await makeRestaurant();
    await makeMember(await makeUser(), r);
    const [card] = await restaurantCards();
    expect(card.setup?.find((check) => check.key === 'owner')?.missing).toBe(false);
    expect(card.signupDays).toHaveLength(7);
  });
});
