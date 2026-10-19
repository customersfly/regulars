import { describe, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { restaurant } from '#lib/server/db/schema.js';
import { automationRow, findAutomation } from '#lib/server/automations.js';
import type { TestDb } from '../../../../tests/support/db';
import { bindUploads } from '../../../../tests/support/r2';
import { remote } from '../../../../tests/support/requests';
import { makeRestaurant } from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { createRestaurant } from './create.remote';

// Who may create is `requireAdmin`'s table in access.spec.ts.

const FORM = {
  name: 'Trattoria Sole',
  slug: 'trattoria-sole',
  offerDescription: 'A free tiramisù on your next visit',
  welcomePromoCode: 'sole10',
  redemption: 'online',
  orderingUrl: 'https://order.example.test',
  timezone: 'America/New_York',
  contactEmail: 'Hello@Sole.example.test',
  googleReviewUrl: '',
  googlePlaceId: '',
  address: '1 Main St, Boston, MA 02100'
};

const create = (user: unknown, fields: Record<string, unknown>) =>
  remote(createRestaurant, fields, { user, path: '/admin/restaurants/new' });

const bySlug = async (db: TestDb, slug: string) =>
  (await db.select().from(restaurant).where(eq(restaurant.slug, slug)))[0];

const pngFile = () =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' });

describe('/admin/restaurants/new', () => {
  test('provisions the restaurant, its welcome gift, birthdays on and referrals off', async ({
    db,
    admin
  }) => {
    const outcome = await create(admin, FORM);

    const row = await bySlug(db, 'trattoria-sole');
    expect(outcome).toEqual({
      kind: 'redirect',
      status: 303,
      location: `/admin/restaurants/${row.id}`
    });
    expect(row).toMatchObject({
      name: 'Trattoria Sole',
      contactEmail: 'hello@sole.example.test',
      orderingUrl: 'https://order.example.test',
      logoKey: null
    });
    expect((await findAutomation(row.id, 'welcome'))?.offers[0]).toMatchObject({
      description: 'A free tiramisù on your next visit',
      promoCode: 'SOLE10'
    });
    expect((await automationRow(row.id, 'birthday'))?.status).toBe('active');
    expect((await automationRow(row.id, 'referral'))?.status).not.toBe('active');
  });

  test('stores the logo and points the new row at it', async ({ db, admin }) => {
    const bucket = bindUploads();

    await create(admin, { ...FORM, logo: pngFile() });

    const { logoKey } = await bySlug(db, 'trattoria-sole');
    expect(logoKey).toMatch(/\.png$/);
    expect(bucket.calls).toEqual([`put:${logoKey}`]);
  });

  // Each refusal is on its field, so the page can put it there and open its step.
  test.for([
    ['a reserved signup URL', { slug: 'admin' }, 'slug'],
    ['a missing ordering site while the offer opens online', { orderingUrl: '' }, 'orderingUrl'],
    [
      'a logo that is not a raster image',
      { logo: new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }) },
      'logo'
    ]
  ] as const)('refuses %s without writing anything', async ([, over, field], { db, admin }) => {
    const bucket = bindUploads();

    const outcome = await create(admin, { ...FORM, ...over });

    expect(outcome).toMatchObject({ kind: 'invalid', issues: [{ path: [field] }] });
    expect(await db.select().from(restaurant)).toEqual([]);
    expect(bucket.calls).toEqual([]);
  });

  test('lets an in-store-only restaurant go without an ordering site', async ({ db, admin }) => {
    await create(admin, { ...FORM, redemption: 'in-store', orderingUrl: '' });

    expect(await bySlug(db, 'trattoria-sole')).toMatchObject({
      redemption: 'in-store',
      orderingUrl: null
    });
  });

  test('refuses a taken signup URL on its field and collects the logo it stored', async ({
    admin
  }) => {
    await makeRestaurant({ slug: 'trattoria-sole' });
    const bucket = bindUploads();

    const outcome = await create(admin, { ...FORM, logo: pngFile() });

    expect(outcome).toMatchObject({
      kind: 'invalid',
      issues: [{ path: ['slug'], message: 'That signup URL is already taken. Choose another.' }]
    });
    expect(bucket.calls).toEqual([
      expect.stringMatching(/^put:/),
      expect.stringMatching(/^delete:/)
    ]);
    expect(bucket.store.size).toBe(0);
  });
});
