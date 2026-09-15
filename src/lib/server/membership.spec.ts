import { beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { resetDb } from '../../tests/support/db';
import { makeMember, makeRestaurant, makeUser } from '../../tests/support/seed';
import {
  isMember,
  membershipsFor,
  requireMembership,
  restaurantChoicesFor,
  restaurantsFor
} from './membership';

// The restaurant arrives in the URL as a public slug, so these assertions are
// what stands between an owner and someone else's guest list.

/** A request as the guard sees it: a signed-in user and a path to return to. */
function eventFor(user: unknown): RequestEvent {
  return {
    locals: { user },
    url: new URL('https://test.local/dashboard/whatever')
  } as unknown as RequestEvent;
}

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => Promise<unknown>) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

describe('requireMembership', () => {
  beforeEach(resetDb);

  it('returns the restaurant to an owner who belongs to it', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const got = await requireMembership(eventFor(owner), rest.slug);

    expect(got.id).toBe(rest.id);
    expect(got.slug).toBe(rest.slug);
  });

  it('refuses a restaurant the owner does not belong to', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);

    const thrown = await thrownBy(() => requireMembership(eventFor(owner), theirs.slug));

    expect(thrown?.status).toBe(404);
  });

  it('says the same thing for a restaurant that does not exist', async () => {
    // To somebody holding no membership, "not yours" and "no such thing" are the same answer.
    const owner = await makeUser();
    const missing = await thrownBy(() => requireMembership(eventFor(owner), 'no-such-slug'));

    const rest = await makeRestaurant();
    const notMine = await thrownBy(() => requireMembership(eventFor(owner), rest.slug));

    expect(missing?.status).toBe(404);
    expect(notMine?.status).toBe(missing?.status);
  });

  it('refuses the restaurant id, which is no longer what addresses the surface', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    expect((await thrownBy(() => requireMembership(eventFor(owner), rest.id)))?.status).toBe(404);
  });

  it('refuses an owner with no memberships at all', async () => {
    const rest = await makeRestaurant();
    const stranger = await makeUser();

    expect((await thrownBy(() => requireMembership(eventFor(stranger), rest.slug)))?.status).toBe(
      404
    );
  });

  it('answers an admin for a restaurant they hold no membership in', async () => {
    // An admin holds no membership rows; the role is the authorization.
    const rest = await makeRestaurant();
    const admin = await makeUser({ role: 'admin' });

    const got = await requireMembership(eventFor(admin), rest.slug);

    expect(got.id).toBe(rest.id);
    expect(got.slug).toBe(rest.slug);
  });

  it('still tells an admin a restaurant that does not exist is not found', async () => {
    const admin = await makeUser({ role: 'admin' });

    expect((await thrownBy(() => requireMembership(eventFor(admin), 'no-such-slug')))?.status).toBe(
      404
    );
  });

  it('still refuses an admin the restaurant id in the slug position', async () => {
    const rest = await makeRestaurant();
    const admin = await makeUser({ role: 'admin' });

    expect((await thrownBy(() => requireMembership(eventFor(admin), rest.id)))?.status).toBe(404);
  });

  it('refuses a staff account, which has no business on the owner surface', async () => {
    // Staff hold a membership too, so the role check has to stand on its own.
    const rest = await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    expect((await thrownBy(() => requireMembership(eventFor(staff), rest.slug)))?.status).toBe(403);
  });

  it('sends a signed-out visitor to log in, with somewhere to come back to', async () => {
    const rest = await makeRestaurant();

    const thrown = await thrownBy(() => requireMembership(eventFor(undefined), rest.slug));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
  });
});

describe('membershipsFor', () => {
  beforeEach(resetDb);

  it('lists every restaurant an account reaches, by name', async () => {
    const owner = await makeUser();
    const zulu = await makeRestaurant({ name: 'Zulu' });
    const alpha = await makeRestaurant({ name: 'Alpha' });
    await makeMember(owner.id, zulu.id);
    await makeMember(owner.id, alpha.id);

    expect((await membershipsFor(owner.id)).map((r) => r.name)).toEqual(['Alpha', 'Zulu']);
  });

  it('gives an account with none an empty list rather than failing', async () => {
    const owner = await makeUser();
    expect(await membershipsFor(owner.id)).toEqual([]);
  });

  it('does not leak another account’s restaurants', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const me = await makeUser();
    const them = await makeUser();
    await makeMember(me.id, mine.id);
    await makeMember(them.id, theirs.id);

    expect((await membershipsFor(me.id)).map((r) => r.id)).toEqual([mine.id]);
  });
});

describe('restaurantsFor', () => {
  beforeEach(resetDb);

  it('gives an owner exactly their memberships', async () => {
    const mine = await makeRestaurant();
    await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);

    expect((await restaurantsFor(owner)).map((r) => r.id)).toEqual([mine.id]);
  });

  it('gives an admin every restaurant, by name, without a single membership', async () => {
    const zulu = await makeRestaurant({ name: 'Zulu' });
    const alpha = await makeRestaurant({ name: 'Alpha' });
    const admin = await makeUser({ role: 'admin' });

    const got = await restaurantsFor(admin);

    expect(got.map((r) => r.name)).toEqual(['Alpha', 'Zulu']);
    expect(got.map((r) => r.id)).toEqual([alpha.id, zulu.id]);
  });

  it('does not widen a staff account the same way', async () => {
    const rest = await makeRestaurant();
    await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    expect((await restaurantsFor(staff)).map((r) => r.id)).toEqual([rest.id]);
  });
});

describe('restaurantChoicesFor', () => {
  beforeEach(resetDb);

  it('carries what the chooser draws a restaurant with', async () => {
    const rest = await makeRestaurant({ logoKey: 'logos/abc', pausedAt: new Date() });
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const [got] = await restaurantChoicesFor(owner);

    expect(got.logoKey).toBe('logos/abc');
    expect(got.pausedAt).toBeInstanceOf(Date);
    expect(got.isDemo).toBe(false);
  });

  it('widens an admin to every restaurant, on the same fork', async () => {
    await makeRestaurant({ name: 'Zulu' });
    await makeRestaurant({ name: 'Alpha' });
    const admin = await makeUser({ role: 'admin' });

    expect((await restaurantChoicesFor(admin)).map((r) => r.name)).toEqual(['Alpha', 'Zulu']);
  });

  it('leaves the switcher narrow', async () => {
    const rest = await makeRestaurant({ logoKey: 'logos/abc' });
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    expect(Object.keys((await restaurantsFor(owner))[0]).sort()).toEqual(['id', 'name', 'slug']);
  });
});

describe('isMember', () => {
  beforeEach(resetDb);

  it('answers true only for a pair that exists', async () => {
    const rest = await makeRestaurant();
    const other = await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    expect(await isMember(staff.id, rest.id)).toBe(true);
    expect(await isMember(staff.id, other.id)).toBe(false);
  });
});
