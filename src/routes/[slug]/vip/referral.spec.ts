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
import { actions, load } from './+page.server';

// The referral credit: when it is written, when it is not, and that a bad code still signs up.

// Outside the range `makeCustomer` mints numbers from.
const PHONE = '+12125550123';

function signUp(slug: string, over: Record<string, string> = {}) {
  const form = new FormData();
  form.set('name', 'Alex Friend');
  form.set('email', 'friend@example.test');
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
  } as unknown as Parameters<typeof load>[0]) as Promise<{
    via: string | null;
    ref: string | null;
    invitedBy: string | null;
  }>;

async function guest(email = 'friend@example.test') {
  const db = await testDb();
  const [row] = await db.select().from(customer).where(eq(customer.email, email));
  return row;
}

async function restaurantWith(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  await makeWelcome(rest.id);
  return rest;
}

describe('a friend’s link on the signup page', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('greets the friend by their referrer’s first name, and nothing more of them', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id, { name: 'Rita Referrer' });

    const data = await loadFor(rest.slug, `?ref=${rita.referralCode}`);

    expect(data).toMatchObject({ ref: rita.referralCode, invitedBy: 'Rita' });
    expect(JSON.stringify(data)).not.toContain(rita.id);
    expect(JSON.stringify(data)).not.toContain('Referrer');
  });

  it('hands the page nothing for a code from another restaurant, or none', async () => {
    const rest = await restaurantWith();
    const other = await restaurantWith();
    const stranger = await makeCustomer(other.id);

    for (const query of [`?ref=${stranger.referralCode}`, '?ref=nonsense', '']) {
      expect(await loadFor(rest.slug, query)).toMatchObject({ ref: null, invitedBy: null });
    }
  });

  it('credits a new guest to the friend whose link they opened', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id);

    expect(await signUp(rest.slug, { ref: rita.referralCode })).toMatchObject({ status: 'new' });

    expect(await guest()).toMatchObject({ referredByCustomerId: rita.id, partnerId: null });
  });

  it('still signs up a guest whose code names nobody, as direct', async () => {
    const rest = await restaurantWith();

    expect(await signUp(rest.slug, { ref: 'mistyped' })).toMatchObject({ status: 'new' });
    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('never credits a code from another restaurant', async () => {
    const rest = await restaurantWith();
    const other = await restaurantWith();
    const stranger = await makeCustomer(other.id);

    await signUp(rest.slug, { ref: stranger.referralCode });

    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('never credits anyone with a guest who was already on the list', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id);
    await makeCustomer(rest.id, { email: 'friend@example.test' });

    await signUp(rest.slug, { ref: rita.referralCode });

    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('credits nobody when the referrer signs up again with their own details', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id, { email: 'friend@example.test' });

    await signUp(rest.slug, { ref: rita.referralCode });

    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('beats a partner code on the same link, so the friend stays a direct guest', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id);
    await makePartner(rest.id, { key: 'barber' });

    await signUp(rest.slug, { ref: rita.referralCode, via: 'barber' });

    expect(await guest()).toMatchObject({ referredByCustomerId: rita.id, partnerId: null });
  });

  it('ignores a code on the demo restaurant', async () => {
    const rest = await restaurantWith({ isDemo: true });
    const rita = await makeCustomer(rest.id);

    expect((await loadFor(rest.slug, `?ref=${rita.referralCode}`)).ref).toBeNull();
    await signUp(rest.slug, { ref: rita.referralCode });
    expect((await guest())?.referredByCustomerId ?? null).toBeNull();
  });
});
