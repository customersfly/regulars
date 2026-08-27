import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurantMember, user } from '$lib/server/db/schema';
import { resetDb } from '../../../../tests/support/db';
import { makeMember, makeRestaurant, makeUser } from '../../../../tests/support/seed';
import { actions } from './+page.server';

/**
 * Removing an owner is the inverse of the invite and has to be exactly as
 * narrow: one membership row, never the account. An owner may hold other
 * restaurants, and a staff login's membership is its identity.
 */

function eventFor(id: string, fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return {
    params: { id },
    request: { formData: async () => form },
    url: new URL(`https://test.local/admin/restaurants/${id}?/removeOwner`)
  } as unknown as Parameters<typeof actions.removeOwner>[0];
}

/** SvelteKit's `error` throws; this reads what it threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number };
  }
}

const membershipsOf = (userId: string) =>
  db
    .select({ restaurantId: restaurantMember.restaurantId })
    .from(restaurantMember)
    .where(eq(restaurantMember.userId, userId));

describe('removeOwner', () => {
  beforeEach(resetDb);

  it('deletes the one membership and leaves the account and its other restaurants', async () => {
    const here = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, here.id);
    await makeMember(owner.id, elsewhere.id);

    const result = await actions.removeOwner(eventFor(here.id, { userId: owner.id }));

    expect(result).toEqual({ removed: true, email: owner.email });
    expect((await membershipsOf(owner.id)).map((m) => m.restaurantId)).toEqual([elsewhere.id]);
    expect(await db.select({ id: user.id }).from(user).where(eq(user.id, owner.id))).toHaveLength(1);
  });

  it('leaves the other owners of the same restaurant alone', async () => {
    const rest = await makeRestaurant();
    const going = await makeUser();
    const staying = await makeUser();
    await makeMember(going.id, rest.id);
    await makeMember(staying.id, rest.id);

    await actions.removeOwner(eventFor(rest.id, { userId: going.id }));

    expect(await membershipsOf(staying.id)).toHaveLength(1);
  });

  it('treats an owner already removed as done rather than failed', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();

    const result = await actions.removeOwner(eventFor(rest.id, { userId: owner.id }));

    expect(result).toEqual({ removed: true });
  });

  it('refuses a member that is not an owner', async () => {
    // Membership rows are only created for owners today, but the guard is on
    // the role, not the assumption — a future non-owner member must not be
    // deletable through a button labelled for owners.
    const rest = await makeRestaurant();
    const other = await makeUser({ role: 'admin' });
    await makeMember(other.id, rest.id);

    const result = (await actions.removeOwner(eventFor(rest.id, { userId: other.id }))) as {
      status: number;
      data: Record<string, string>;
    };

    expect(result.status).toBe(400);
    // `removeMessage`, not `message` — the page shows `message` inside the
    // settings form, where this failure would read as a failed save.
    expect(result.data.removeMessage).toContain('Only owners');
    expect(result.data.message).toBeUndefined();
    expect(await membershipsOf(other.id)).toHaveLength(1);
  });

  it('404s for a restaurant that does not exist', async () => {
    const owner = await makeUser();
    const thrown = await thrownBy(() => actions.removeOwner(eventFor('no-such-id', { userId: owner.id })));
    expect(thrown?.status).toBe(404);
  });
});
