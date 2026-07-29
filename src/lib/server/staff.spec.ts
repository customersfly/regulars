import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeRestaurant } from '../../tests/support/seed';
import { restaurantMember, user } from './db/schema';
import { isMember } from './membership';
import { issueStaffCredential, staffEmailFor } from './staff';

/**
 * The staff credential is three writes with no transaction to hold them
 * together, so what matters is what a *second* call does to a half-made
 * account. These cover that, because the failure they describe is silent: a
 * staff login missing its membership signs in perfectly well and then refuses
 * every offer.
 */
describe('issueStaffCredential', () => {
  beforeEach(resetDb);

  it('creates the login and links it to its restaurant', async () => {
    const rest = await makeRestaurant();

    const credential = await issueStaffCredential(rest);

    expect(credential).toMatchObject({ email: staffEmailFor(rest.slug), rotated: false });
    expect(credential.password).toBeTruthy();

    const db = await testDb();
    const [row] = await db.select().from(user).where(eq(user.email, credential.email));
    expect(row.role).toBe('staff');
    expect(await isMember(row.id, rest.id)).toBe(true);
  });

  it('rotating keeps the membership rather than duplicating it', async () => {
    const rest = await makeRestaurant();
    await issueStaffCredential(rest);

    const again = await issueStaffCredential(rest);

    expect(again.rotated).toBe(true);
    const db = await testDb();
    // The link is written on both branches, so the unique pair is what stops a
    // rotation quietly adding a second row every time.
    expect(await db.select().from(restaurantMember)).toHaveLength(1);
  });

  it('repairs a login whose membership never got written', async () => {
    // The reason the link is attempted on the rotate branch too. Three writes,
    // no transaction: a create that failed after the user row leaves an account
    // that signs in and can redeem nothing, and rotation only touches the
    // password — so without this, nothing ever writes the missing row.
    const rest = await makeRestaurant();
    await issueStaffCredential(rest);

    const db = await testDb();
    const [row] = await db.select().from(user).where(eq(user.email, staffEmailFor(rest.slug)));
    await db.delete(restaurantMember).where(eq(restaurantMember.userId, row.id));
    expect(await isMember(row.id, rest.id)).toBe(false);

    await issueStaffCredential(rest);

    expect(await isMember(row.id, rest.id)).toBe(true);
  });
});
