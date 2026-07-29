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
 * `/dashboard` establishes it by taking the restaurant from the signed-in
 * owner's own session and never from the request. Do not call this from a
 * handler that has done neither.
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

  const existing = await ctx.internalAdapter.findUserByEmail(email, { includeAccounts: true });
  if (existing) {
    const credential = existing.accounts.find((a) => a.providerId === 'credential');
    if (credential) await ctx.internalAdapter.updatePassword(existing.user.id, hashed);
    else
      await ctx.internalAdapter.createAccount({
        userId: existing.user.id,
        providerId: 'credential',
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

  const created = await ctx.internalAdapter.createUser({
    email,
    name: `${rest.name} staff`,
    role: 'staff'
  });
  // Which restaurant this login is for. Separate write because there are no
  // interactive transactions here; the order is deliberate — an account with
  // no membership can reach nothing, whereas a membership with no account is
  // impossible, since the foreign key would refuse it.
  await db.insert(restaurantMember).values({ userId: created.id, restaurantId: rest.id });
  await ctx.internalAdapter.createAccount({
    userId: created.id,
    providerId: 'credential',
    accountId: created.id,
    password: hashed
  });
  return { email, password, rotated: false };
}
