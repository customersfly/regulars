import { describe, expect, onTestFinished, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { restaurant } from '#lib/server/db/schema.js';
import { automationRow, findAutomation } from '#lib/server/automations.js';
import type { TestDb } from '../../../../../tests/support/db';
import { bindUploads, fakeBucket, type FakeBucket } from '../../../../../tests/support/r2';
import { routeEvent, settle } from '../../../../../tests/support/requests';
import { makeRestaurant } from '../../../../../tests/support/seed';
import { test } from '../../../../../tests/support/test';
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

type Request = NonNullable<Parameters<typeof routeEvent>[1]>;

async function create(user: unknown, fields: Request['fields'], bucket?: FakeBucket) {
  bindUploads(bucket ?? null);
  const event = await routeEvent('/admin/restaurants/new', { user, fields });
  return settle(() => actions.default(event as unknown as Parameters<typeof actions.default>[0]));
}

const bySlug = async (db: TestDb, slug: string) =>
  (await db.select().from(restaurant).where(eq(restaurant.slug, slug)))[0];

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

  test('refuses a taken signup URL and collects the logo it stored', async ({ admin }) => {
    await makeRestaurant({ slug: 'trattoria-sole' });
    const bucket = fakeBucket();
    const logo = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', {
      type: 'image/png'
    });

    const outcome = await create(admin, { ...FORM, logo }, bucket);

    // Named, so the page can show the refusal beside the signup URL field.
    expect(outcome).toMatchObject({ kind: 'fail', status: 409, data: { rejectedSlug: FORM.slug } });
    expect(bucket.calls).toEqual([
      expect.stringMatching(/^put:/),
      expect.stringMatching(/^delete:/)
    ]);
    expect(bucket.store.size).toBe(0);
  });

  // setup-state relies on this: no restaurant outlives a failed provisioning.
  test('deletes the restaurant again when its automations cannot be created', async ({
    db,
    admin
  }) => {
    // `db` is shared with every other file this worker runs, so the spies come off.
    const broken = vi.spyOn(db, 'with').mockImplementationOnce(() => {
      throw new Error('connection reset');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => (broken.mockRestore(), logged.mockRestore()));

    expect(await create(admin, FORM)).toMatchObject({ kind: 'fail', status: 500 });

    expect(broken).toHaveBeenCalledOnce();
    expect(await bySlug(db, FORM.slug)).toBeUndefined();
  });

  test('refuses a reserved signup URL without writing anything', async ({ db, admin }) => {
    const outcome = await create(admin, { ...FORM, slug: 'admin' });

    expect(outcome).toMatchObject({ kind: 'fail', status: 400, data: { rejectedSlug: 'admin' } });
    expect(await bySlug(db, 'admin')).toBeUndefined();
  });
});
