import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { isAdmin } from './auth';
import { db } from './db';
import { restaurant, restaurantMember } from './db/schema';
import { loginUrlFor } from './redirect';

/**
 * Which restaurants an account may act on.
 *
 * This replaced a `user.restaurantId` scalar, and with it the security argument
 * the owner surface used to rest on. That argument was: the restaurant id comes
 * from the session and never from the request, so there is nothing in a form
 * for a crafted post to point at somebody else's restaurant.
 *
 * That is no longer true and cannot be — an owner with three restaurants has to
 * say which one, so the restaurant now arrives in the URL as a slug, where
 * anyone can type anything. **That slug is untrusted input**, and a public one:
 * it is printed on every QR code. What keeps the surface safe is that
 * `requireMembership` re-checks the row on every load and every action, never
 * that the parameter was hard to reach or hard to guess. Every owner-facing
 * entry point must go through it; a layout guard does not protect a POST to a
 * child action.
 */

/** The restaurants an account can reach, for the picker and the switcher. */
export async function membershipsFor(userId: string) {
  return db
    .select({ id: restaurant.id, name: restaurant.name, slug: restaurant.slug })
    .from(restaurantMember)
    .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
    .where(eq(restaurantMember.userId, userId))
    .orderBy(asc(restaurant.name));
}

/**
 * The restaurants an account reaches on the owner surface — for the `/dashboard`
 * chooser and the layout's switcher.
 *
 * An admin is an owner of every restaurant there, so the answer is the whole
 * table rather than a join on rows that do not exist: admins hold no
 * memberships, and writing one per restaurant would be a second copy of "all of
 * them" to keep right on every create and delete (decisions.md §38). Same shape
 * as `membershipsFor`, so nothing downstream knows which it got.
 */
export async function restaurantsFor(account: { id: string; role?: string | null }) {
  if (!isAdmin(account)) return membershipsFor(account.id);
  return db
    .select({ id: restaurant.id, name: restaurant.name, slug: restaurant.slug })
    .from(restaurant)
    .orderBy(asc(restaurant.name));
}

/** Whether this account may act on this restaurant. One indexed lookup. */
export async function isMember(userId: string, restaurantId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: restaurantMember.id })
    .from(restaurantMember)
    .where(
      and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, restaurantId))
    )
    .limit(1);
  return Boolean(row);
}

/**
 * The restaurant an owner-facing route is looking at, verified.
 *
 * `slug` comes from the route parameter, so it is attacker-controlled; for an
 * owner the membership lookup below is the whole authorization, and for an
 * admin the role is — they are an owner of every restaurant on this surface,
 * so the slug only has to exist (decisions.md §38). Returns the full row so
 * callers read exactly as they did when this was the session's own id.
 *
 * Keyed on the slug rather than the id because the owner surface is addressed
 * by slug (`/dashboard/trattoria-sole`), matching the public `/{slug}/vip`.
 * That is safe to build on: the slug is unique, and nothing can change it once
 * the restaurant exists — the printed QR codes depend on it.
 */
export async function requireMembership(event: RequestEvent, slug: string) {
  const { user: signedIn } = event.locals;
  // `pathname`, not the whole URL: inside a form action the submission has
  // already replaced the page's real query string (with the action marker,
  // which `loginUrlFor` strips itself), so the URL form has nothing worth
  // keeping and the path is the most that can honestly be sent back to.
  if (!signedIn) redirect(302, loginUrlFor(event.url.pathname));
  const admin = isAdmin(signedIn);
  if (!admin && signedIn.role !== 'owner') error(403, 'This area is for restaurant owners.');

  // Same shape either way — the join is what an owner's answer depends on and
  // an admin's does not; it is skipped rather than given rows to match.
  const [row] = admin
    ? await db
        .select({ rest: restaurant })
        .from(restaurant)
        .where(eq(restaurant.slug, slug))
        .limit(1)
    : await db
        .select({ rest: restaurant })
        .from(restaurantMember)
        .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
        .where(and(eq(restaurantMember.userId, signedIn.id), eq(restaurant.slug, slug)))
        .limit(1);

  // Deliberately the same 404 whether the restaurant does not exist or simply
  // is not theirs — not to conceal which restaurants exist, which slugs cannot
  // do anyway (they are printed on the QR codes and served at /{slug}/vip), but
  // because to somebody holding no membership the two are the same answer and
  // there is nothing to gain by telling them apart.
  if (!row) error(404, 'That restaurant was not found.');
  return row.rest;
}
