import { describe, expect } from 'vitest';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeMember, makeRestaurant } from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import { load } from './+page.server';

// The chooser is a fork: through, chooser, or refusal, and the empty case forks
// again by role. What each card draws is `restaurantActivity`'s (dashboard.spec).

async function choose(user: unknown) {
  const event = await routeEvent('/dashboard', { user });
  return settle(() => load(event as unknown as Parameters<typeof load>[0]));
}

describe('/dashboard chooser', () => {
  test('sends the owner of one restaurant straight through', async ({ owner }) => {
    const rest = await makeRestaurant();
    await makeMember(owner.id, rest.id);

    expect(await choose(owner)).toEqual({
      kind: 'redirect',
      status: 302,
      location: `/dashboard/${rest.slug}`
    });
  });

  test('offers an admin every restaurant, flagged as the admin view', async ({ admin }) => {
    const first = await makeRestaurant({ name: 'Alpha' });
    const second = await makeRestaurant({ name: 'Zulu' });

    expect(await choose(admin)).toMatchObject({
      kind: 'data',
      data: { admin: true, restaurants: [{ id: first.id }, { id: second.id }] }
    });
  });

  test('refuses an owner with no restaurants', async ({ owner }) => {
    expect(await choose(owner)).toMatchObject({ kind: 'error', status: 403 });
  });

  // An admin can sign in before the first restaurant exists; /admin is where they are created.
  test('sends an admin on an empty system to /admin, not a 403 about linking', async ({
    admin
  }) => {
    expect(await choose(admin)).toEqual({ kind: 'redirect', status: 302, location: '/admin' });
  });
});
