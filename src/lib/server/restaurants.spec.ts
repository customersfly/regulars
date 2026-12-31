import { asc, eq, sql } from 'drizzle-orm';
import { env } from 'cloudflare:workers';
import { describe, expect, onTestFinished, vi } from 'vitest';
import type { RestaurantInput } from '#lib/validation.js';
import { partsInZone } from '#lib/wall-clock.js';
import { makeCustomer, makeMember, makeRestaurant, makeUser } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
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
  });

  test.for([
    ['online with neither site nor phone', { orderingUrl: '' }, 'orderingUrl'],
    ['a reserved slug', { slug: 'admin' }, 'slug'],
    ['a slug of the wrong shape', { slug: 'Luigi’s!' }, 'slug'],
    ['a name no text could carry', { name: '寿司屋' }, 'name'],
    // Postgres reads an offset's sign the other way round, and an abbreviation has no seasons.
    ['a bare offset as the time zone', { timezone: '+05:00' }, 'timezone'],
    ['an abbreviation as the time zone', { timezone: 'EST' }, 'timezone'],
    ['a time zone that does not exist', { timezone: 'America/Springfield' }, 'timezone'],
  ] as const)('refuses %s on its field', async ([, values, field], { db: _db }) => {
    const outcome = await createRestaurant(input(values));
    expect(outcome).toMatchObject({ problems: [[field, expect.any(String)]] });
  });

  // One runtime lists only the first of each pair and another only the second.
  test.for([
    ['America/Indianapolis', 'America/Indiana/Indianapolis'],
    ['America/Louisville', 'America/Kentucky/Louisville'],
    ['Asia/Calcutta', 'Asia/Kolkata'],
    ['Europe/Kiev', 'Europe/Kyiv'],
  ])('takes %s and its other name %s, and Postgres reads both alike', async (names, { db }) => {
    for (const [i, timezone] of names.entries()) {
      expect(await createRestaurant(input({ slug: `zone-${i}`, timezone }))).toHaveProperty('id');
    }
    const at = new Date('2026-07-04T18:30:00Z');
    const rows = await db.execute<{ hour: number }>(
      sql`select extract(hour from ${at.toISOString()}::timestamptz at time zone ${restaurant.timezone})::int as hour from ${restaurant}`,
      'objects',
    );
    const { hour } = partsInZone(at, names[0]);
    expect(rows).toEqual([{ hour }, { hour }]);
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

  test('answers a failed logo store on the form, so the same file can be sent again', async ({
    db: _db,
  }) => {
    vi.spyOn(env.UPLOADS, 'put').mockRejectedValueOnce(new Error('R2 down'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    expect(await createRestaurant(input(), png())).toMatchObject({
      problems: [['form', expect.stringContaining('Try again')]],
    });
    expect(await createRestaurant(input(), png())).toHaveProperty('id');
  });
});

test('updateRestaurant holds the online door to the same rule', async ({ db: _db }) => {
  const r = await makeRestaurant();
  const settings = { ...input({ orderingUrl: '' }) };
  expect(await updateRestaurant(r.id, settings)).toMatchObject({
    problems: [['orderingUrl', expect.any(String)]],
  });
  // The page settles its fields on `stored`, so it is what the row holds, not what was typed.
  const typed = { ...settings, redemption: 'in-store', orderingPhone: '617 555 0142' };
  expect(await updateRestaurant(r.id, typed)).toMatchObject({
    saved: true,
    stored: { orderingUrl: null, orderingPhone: '+16175550142' },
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

  test('the cards read memberships for the owner check, and count the week’s signups', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    await makeMember(await makeUser(), r);
    await makeCustomer(r);
    const [card] = await restaurantCards();
    expect(card.setup?.find((check) => check.key === 'owner')?.missing).toBe(false);
    expect(card.signupDays).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });

  test.for([
    // 23:30 the evening after clocks went back, and 00:30 two nights after they went forward.
    ['back', '2026-11-03T04:30:00Z', '2026-11-01T17:00:00Z', [0, 0, 0, 0, 0, 1, 0]],
    ['forward', '2027-03-16T04:30:00Z', '2027-03-14T17:00:00Z', [0, 0, 0, 0, 1, 0, 0]],
  ] as const)(
    'the week shows each day once after clocks go %s',
    async ([, now, joined, days], { db: _db }) => {
      const r = await makeRestaurant({ timezone: 'America/New_York' });
      await makeCustomer(r, { createdAt: new Date(joined) });
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
      onTestFinished(() => void vi.useRealTimers());
      const [card] = await restaurantCards([r.id]);
      expect(card.signupDays).toEqual(days);
    },
  );
});
