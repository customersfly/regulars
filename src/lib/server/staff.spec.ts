import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeRestaurant } from '../../tests/support/seed';
import { auth } from './auth';
import { restaurantMember, user } from './db/schema';
import { isMember } from './membership';
import { issueStaffCredential, staffEmailFor } from './staff';

// `auth` carries the sveltekitCookies plugin, whose after-hook asks SvelteKit
// for the current request to copy the session cookie onto — and outside a
// request SvelteKit throws rather than answering "none". The plugin itself
// treats no event as nothing to do, so that is what it is told here: the tests
// below sign in through the API and read the result, and no cookie is wanted.
vi.mock('$app/server', () => ({ getRequestEvent: () => undefined }));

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

  it('issues a credential that signs in, and a rotation retires the old one', async () => {
    // The one place the whole path is walked: what this function writes has to
    // be what Better Auth's sign-in later looks for. Since 1.7 that lookup keys
    // the account on `(issuer, accountId)` rather than the provider, so an
    // account written without the issuer is created without complaint and then
    // never matches — the login fails as "wrong password", with nothing to say
    // why. Signing in with the freshly issued password is the check that the
    // two agree.
    const rest = await makeRestaurant();
    const first = await issueStaffCredential(rest);

    const signIn = (password: string) =>
      auth.api.signInEmail({ body: { email: first.email, password } });

    expect((await signIn(first.password)).user.email).toBe(first.email);

    const second = await issueStaffCredential(rest);
    // A rotation replaces the password rather than adding a second credential.
    await expect(signIn(first.password)).rejects.toThrow();
    expect((await signIn(second.password)).user.email).toBe(first.email);
  });
});
