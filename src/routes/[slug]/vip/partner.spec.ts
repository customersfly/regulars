import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { resetProviders } from '../../../tests/support/providers';
import {
  makeCustomer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../../tests/support/seed';
import { customer } from '$lib/server/db/schema';
import { setPartnerRetired } from '$lib/server/partners';
import { actions, load } from './+page.server';

/**
 * A partner code is the signup page with `?via={key}` on the end, and the only
 * thing it changes is which source a new guest is credited to (decisions.md
 * §53). Everything here is about that credit: when it is written, when it is
 * not, and that a code which names nothing still signs the guest up.
 */

// Outside the range `makeCustomer` mints numbers from.
const PHONE = '+12125550123';

function signUp(slug: string, over: Record<string, string> = {}) {
  const form = new FormData();
  form.set('name', 'Nadia');
  form.set('email', 'guest@example.test');
  form.set('phone', PHONE);
  form.set('consent', 'on');
  for (const [key, value] of Object.entries(over)) form.set(key, value);

  return actions.default({
    params: { slug },
    url: new URL(`https://test.local/${slug}/vip`),
    request: { formData: async () => form },
    getClientAddress: () => '203.0.113.7',
    cookies: { set: () => {}, get: () => undefined }
  } as unknown as Parameters<(typeof actions)['default']>[0]);
}

const loadFor = (slug: string, query = '') =>
  load({
    params: { slug },
    url: new URL(`https://test.local/${slug}/vip${query}`)
  } as unknown as Parameters<typeof load>[0]) as Promise<{ via: string | null }>;

async function guest(email = 'guest@example.test') {
  const db = await testDb();
  const [row] = await db.select().from(customer).where(eq(customer.email, email));
  return row;
}

async function restaurantWith(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  await makeWelcome(rest.id);
  return rest;
}

describe('a partner code on the signup page', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('hands the page only a key that names one of this restaurant’s partners', async () => {
    const rest = await restaurantWith();
    const other = await restaurantWith();
    await makePartner(rest.id, { key: 'barber' });
    await makePartner(other.id, { key: 'gym' });

    expect((await loadFor(rest.slug, '?via=BARBER')).via).toBe('barber');
    // Another restaurant's key, a mistyped one, and none at all look alike to
    // the page: a signup form with nothing carried over.
    expect((await loadFor(rest.slug, '?via=gym')).via).toBeNull();
    expect((await loadFor(rest.slug, '?via=nonsense')).via).toBeNull();
    expect((await loadFor(rest.slug)).via).toBeNull();
  });

  it('credits a new guest to the partner whose code they scanned', async () => {
    const rest = await restaurantWith();
    const barber = await makePartner(rest.id, { key: 'barber' });

    await signUp(rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBe(barber.id);
  });

  it('still signs up a guest whose code names no partner, as direct', async () => {
    // A printed code must never turn a guest away — a mistyped key is a guest
    // who joined, credited to nobody.
    const rest = await restaurantWith();

    expect(await signUp(rest.slug, { via: 'mistyped' })).toMatchObject({ status: 'new' });
    expect((await guest()).partnerId).toBeNull();
  });

  it('never credits a partner with a guest who was already on the list', async () => {
    const rest = await restaurantWith();
    await makePartner(rest.id, { key: 'barber' });
    await makeCustomer(rest.id, { email: 'guest@example.test' });

    await signUp(rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBeNull();
  });

  it('credits a retired partner, whose sign may still be in the window', async () => {
    const rest = await restaurantWith();
    const barber = await makePartner(rest.id, { key: 'barber' });
    await setPartnerRetired(rest.id, 'barber', true);

    await signUp(rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBe(barber.id);
  });

  it('ignores a key on the demo restaurant', async () => {
    const rest = await restaurantWith({ isDemo: true });
    await makePartner(rest.id, { key: 'barber' });

    expect((await loadFor(rest.slug, '?via=barber')).via).toBeNull();
    await signUp(rest.slug, { via: 'barber' });
    expect((await guest()).partnerId).toBeNull();
  });
});
