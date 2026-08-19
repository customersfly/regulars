import { createLocalAccountIssuer } from 'better-auth/db';
import { auth } from './auth';
import { generateStaffPassword } from './codes';
import { db } from './db';
import { restaurantMember } from './db/schema';

/**
 * The login name for a restaurant's shared staff credential.
 *
 * It's a synthetic address on a subdomain that has no mailboxes and never will:
 * staff sign in with something they can read off a card and type on a phone,
 * and nobody needs to receive mail as "the staff of Fioritaly". It still has to
 * parse as an email, because Better Auth validates the field either way.
 */
export function staffEmailFor(slug: string): string {
  return `${slug}@staff.customersfly.com`;
}

/**
 * Who vouches for the staff credential's identifier. Better Auth 1.7 keys an
 * account on `(issuer, accountId)`, and a password account's issuer is the
 * synthetic `local:credential` — the same value `updatePassword` and the
 * sign-in route select on, so it comes from their helper rather than being
 * spelled here. Migration 0026 stamped every pre-1.7 row with it.
 */
const STAFF_ISSUER = createLocalAccountIssuer('credential');

export interface StaffCredential {
  email: string;
  /** Plaintext. The only moment it exists in readable form. */
  password: string;
  /** False when this is the account's first password, true when it replaced one. */
  rotated: boolean;
}

/**
 * Creates a restaurant's shared staff login, or rotates its password.
 *
 * **Authorization is the caller's job — this function proves nothing about who
 * is asking.** `/admin` establishes it with the admin guard (hook plus layout);
 * `/dashboard` establishes it with `requireMembership`, which checks the
 * restaurant named in the URL against the signed-in owner's memberships. Do not
 * call this from a handler that has done neither.
 *
 * It deliberately does not go through `auth.api.setUserPassword` /
 * `revokeUserSessions`, and the two obvious ways to make those work for an
 * owner are both wrong:
 *
 * - **Omitting the request headers doesn't work.** Both endpoints are declared
 *   `use: [adminMiddleware]`, which resolves the session and throws
 *   UNAUTHORIZED when there isn't one. (`createUser` is the exception the
 *   owner-invite comment warns about — it carries no such middleware and only
 *   checks when headers are present. That warning is about `createUser`
 *   specifically and still stands.)
 * - **Widening `ROLES` is worse.** Better Auth's `hasPermission` reads the
 *   *caller's* role and never looks at the user being targeted, and the admin
 *   endpoints are mounted publicly at `/api/auth/admin/*`. Granting `owner` a
 *   `set-password` permission would let any owner POST a CustomersFly admin's
 *   user id and put a password on an account that deliberately has none.
 *
 * So it uses the same internal calls Better Auth's own handler makes *after*
 * its permission check. `InternalAdapter` is a typed interface, so a signature
 * change in a Better Auth upgrade fails `npm run check` rather than breaking
 * quietly at runtime.
 */
export async function issueStaffCredential(rest: {
  id: string;
  name: string;
  slug: string;
}): Promise<StaffCredential> {
  const email = staffEmailFor(rest.slug).toLowerCase();
  const password = generateStaffPassword();
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(password);

  /**
   * Link the login to its restaurant, from whichever branch got here.
   *
   * Idempotent, and attempted on both paths on purpose. There are three writes
   * here and no transaction to hold them together, so a create that fails
   * part-way leaves a user row a later call finds and treats as existing —
   * which is exactly how the credential-account repair below already works.
   * Without the same treatment for the membership, nothing would ever write
   * the missing row: rotation only touches the password, so the login would
   * sign in happily and then refuse every offer as belonging to a different
   * restaurant. Wrong, and unfixable from the admin UI.
   */
  const link = (userId: string) =>
    db
      .insert(restaurantMember)
      .values({ userId, restaurantId: rest.id })
      .onConflictDoNothing({
        target: [restaurantMember.userId, restaurantMember.restaurantId]
      });

  const existing = await ctx.internalAdapter.findUserByEmail(email, { includeAccounts: true });
  if (existing) {
    await link(existing.user.id);
    const credential = existing.accounts.find((a) => a.providerId === 'credential');
    if (credential) await ctx.internalAdapter.updatePassword(existing.user.id, hashed);
    else
      await ctx.internalAdapter.createAccount({
        userId: existing.user.id,
        providerId: 'credential',
        issuer: STAFF_ISSUER,
        accountId: existing.user.id,
        password: hashed
      });
    // Setting a password leaves existing sessions alive, so a rotation prompted
    // by staff turnover would otherwise change nothing for the person it is
    // being rotated away from.
    //
    // Strictly after the password write, never concurrent with it: if the
    // sessions were cleared first, someone who knows the old password — which
    // is exactly who a rotation is aimed at — could sign in during the gap and
    // hold a session that outlives the rotation.
    await ctx.internalAdapter.deleteUserSessions(existing.user.id);
    // A user row can exist with no credential account (a create that got as far
    // as the user and no further). Issuing that account's first password is a
    // creation, not a rotation, and the UI says one or the other.
    return { email, password, rotated: Boolean(credential) };
  }

  const created = await ctx.internalAdapter.createUser(
    {
      email,
      name: `${rest.name} staff`,
      role: 'staff'
    },
    // The provisioning origin, for Better Auth's `user.validateUserInfo` gate.
    // Not configured here, but the argument is required — and `admin` is true:
    // this account exists because an administrator issued it, exactly as the
    // admin plugin's own create-user endpoint reports itself.
    { method: 'admin' }
  );
  // Before the password, so an account that can be signed into can always
  // reach its restaurant. The reverse order would leave a working login that
  // redeems nothing; this one leaves a login nobody can sign into yet, which
  // the next call repairs.
  await link(created.id);
  await ctx.internalAdapter.createAccount({
    userId: created.id,
    providerId: 'credential',
    issuer: STAFF_ISSUER,
    accountId: created.id,
    password: hashed
  });
  return { email, password, rotated: false };
}
