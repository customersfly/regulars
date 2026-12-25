import { and, asc, eq } from 'drizzle-orm';
import { EMAIL_RE } from '#lib/validation.js';
import { db } from '#lib/server/db/index.js';
import { restaurantMember, user } from '#lib/server/db/schema.js';
import { ownerInviteEmail } from '#lib/server/email/owner-invite.js';
import { sendEmail } from '#lib/server/email/send.js';

/** Owners are accounts with a `restaurant_member` row; nothing else marks them. */

export interface Owner {
  id: string;
  name: string;
  email: string;
}

export async function listOwners(restaurantId: string): Promise<Owner[]> {
  return db()
    .select({ id: user.id, name: user.name, email: user.email })
    .from(restaurantMember)
    .innerJoin(user, eq(user.id, restaurantMember.userId))
    .where(eq(restaurantMember.restaurantId, restaurantId))
    .orderBy(asc(user.email));
}

export type InviteOutcome =
  | { invited: true; email: string; emailSent: boolean }
  | { problems: ['name' | 'email' | 'form', string][] };

/**
 * Gives a restaurant to an owner: creates the account if the address has none, adds the
 * membership (inviting twice is not an error) and emails where to sign in. An address that
 * already owns somewhere gains this restaurant.
 */
export async function inviteOwner(
  restaurant: { id: string; name: string },
  input: { name: string; email: string },
  origin: string,
): Promise<InviteOutcome> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const problems: ['name' | 'email', string][] = [];
  if (!name) problems.push(['name', 'Enter the owner’s name.']);
  if (!EMAIL_RE.test(email))
    problems.push(['email', 'Enter an email address, such as owner@restaurant.com.']);
  if (problems.length) return { problems };

  // The unique email is the lock: two invites for one new address make one account.
  await db()
    .insert(user)
    .values({ id: crypto.randomUUID(), name, email, emailVerified: true })
    .onConflictDoNothing();
  const [account] = await db()
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  if (account.role === 'admin') {
    return {
      problems: [
        ['form', 'That address is an admin account, which already reaches every restaurant.'],
      ],
    };
  }
  await db()
    .insert(restaurantMember)
    .values({ userId: account.id, restaurantId: restaurant.id })
    .onConflictDoNothing();

  // Not written to the message ledger: that is the guests' delivery history.
  const sent = await sendEmail(
    ownerInviteEmail(email, { name, restaurantName: restaurant.name, loginUrl: `${origin}/login` }),
  );
  return { invited: true, email, emailSent: sent.status === 'sent' };
}

/**
 * Takes a restaurant away from an owner: the membership row only. The account, its sessions
 * and its other restaurants stay; every guard re-reads membership.
 */
export async function removeOwner(restaurantId: string, userId: string): Promise<string | null> {
  const [removed] = await db()
    .delete(restaurantMember)
    .where(
      and(eq(restaurantMember.restaurantId, restaurantId), eq(restaurantMember.userId, userId)),
    )
    .returning({ userId: restaurantMember.userId });
  if (!removed) return null;
  const [account] = await db().select({ email: user.email }).from(user).where(eq(user.id, userId));
  return account?.email ?? null;
}
