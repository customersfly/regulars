import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { automationRow, findAutomation } from '$lib/server/automations';
import { resetDb } from '../../../../tests/support/db';
import { fakeBucket, type FakeBucket } from '../../../../tests/support/r2';
import { routeEvent } from '../../../../tests/support/requests';
import { thrownBy } from '../../../../tests/support/thrown';
import { makeRestaurant, makeUser } from '../../../../tests/support/seed';
import { actions } from './+page.server';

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

/** Posts the form: the `fail` it returns, or the redirect it throws. */
async function post(fields: Record<string, string | File>, bucket?: FakeBucket) {
  const event = {
    ...(await routeEvent('/admin/restaurants/new', {
      user: await makeUser({ role: 'admin' }),
      fields
    })),
    platform: bucket ? { env: { UPLOADS: bucket } } : undefined
  } as unknown as Parameters<typeof actions.default>[0];
  let result: unknown;
  const thrown = await thrownBy(async () => (result = await actions.default(event)));
  return (thrown ?? result) as {
    status: number;
    location?: string;
    data?: { message: string; rejectedSlug?: string };
  };
}

const bySlug = async (slug: string) =>
  (await db.select().from(restaurant).where(eq(restaurant.slug, slug)))[0];

describe('creating a restaurant', () => {
  beforeEach(resetDb);

  it('provisions the restaurant, its welcome gift, birthdays on and referrals off', async () => {
    const thrown = await post(FORM);

    const row = await bySlug('trattoria-sole');
    expect(thrown).toMatchObject({
      status: 303,
      location: `/admin/restaurants/${row.id}`
    });
    expect(row).toMatchObject({
      name: 'Trattoria Sole',
      timezone: 'America/New_York',
      contactEmail: 'hello@sole.example.test',
      orderingUrl: 'https://order.example.test',
      logoKey: null
    });

    const welcome = await findAutomation(row.id, 'welcome');
    expect(welcome?.offers[0]).toMatchObject({
      description: 'A free tiramisù on your next visit',
      promoCode: 'SOLE10'
    });
    expect((await automationRow(row.id, 'birthday'))?.status).toBe('active');
    expect((await automationRow(row.id, 'referral'))?.status).not.toBe('active');
  });

  it('refuses a taken signup URL and collects the logo it stored', async () => {
    await makeRestaurant({ slug: 'trattoria-sole' });
    const bucket = fakeBucket();
    const logo = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', {
      type: 'image/png'
    });

    const result = await post({ ...FORM, logo }, bucket);

    expect(result.status).toBe(409);
    expect(result.data?.message).toMatch(/already taken/);
    // Named, so the page can show the message beside the signup URL field.
    expect(result.data?.rejectedSlug).toBe('trattoria-sole');
    expect(bucket.calls).toHaveLength(2);
    expect(bucket.store.size).toBe(0);
  });

  it('refuses an invalid form without writing anything', async () => {
    const result = await post({ ...FORM, slug: 'admin' });

    expect(result.status).toBe(400);
    expect(result.data?.message).toMatch(/reserved/);
    expect(result.data?.rejectedSlug).toBe('admin');
    expect(await bySlug('admin')).toBeUndefined();
  });
});
