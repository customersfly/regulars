import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { makeMember, makeRestaurant, makeUser } from '../../tests/support/seed';
import { load } from './+page.server';

/**
 * The chooser is a fork — through, chooser, or refusal — and the empty case
 * forks again by role: an owner with no restaurants has an account problem,
 * an admin on a system with no restaurants does not, and telling the admin
 * "this account isn't linked" would be a wrong sentence about an account that
 * is never linked to anything.
 */

const eventFor = (user: unknown) =>
  ({
    locals: { user },
    url: new URL('https://test.local/dashboard')
  }) as unknown as Parameters<typeof load>[0];

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

describe('/dashboard chooser', () => {
  beforeEach(resetDb);

  it('sends the owner of one restaurant straight through', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(() => load(eventFor(owner)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toBe(`/dashboard/${rest.slug}`);
  });

  it('offers an admin every restaurant, flagged as the admin view', async () => {
    await makeRestaurant();
    await makeRestaurant();
    const admin = await makeUser({ role: 'admin' });

    const data = (await load(eventFor(admin))) as { restaurants: unknown[]; admin: boolean };

    expect(data.restaurants).toHaveLength(2);
    expect(data.admin).toBe(true);
  });

  it('still refuses an owner with no restaurants', async () => {
    const owner = await makeUser();
    expect((await thrownBy(() => load(eventFor(owner))))?.status).toBe(403);
  });

  it('sends an admin on an empty system to /admin, not a 403 about linking', async () => {
    // Pre-launch reality: an admin can sign in before the first restaurant
    // exists, and the header offers them this page. "This account isn't
    // linked to a restaurant yet" is false for them; /admin is where
    // restaurants are created.
    const admin = await makeUser({ role: 'admin' });

    const thrown = await thrownBy(() => load(eventFor(admin)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toBe('/admin');
  });
});
