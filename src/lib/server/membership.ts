import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { isAdmin, type SessionUser } from './auth';
import { db } from './db';
import { restaurant, restaurantMember } from './db/schema';
import { loginUrlFor } from './redirect';
import { modeOf } from '$lib/redemption';

/**
 * Which restaurants an account may act on. The slug in the URL is untrusted
 * and public (it is printed on every QR code): `requireMembership` re-checks
 * the row on every load and every action, and a layout guard does not protect
 * a POST to a child action.
 */

/** The columns the `/dashboard` chooser draws a restaurant with. Not the setup columns: those are the console's. */
const CHOICE_COLUMNS = {
  id: restaurant.id,
  name: restaurant.name,
  slug: restaurant.slug,
  logoKey: restaurant.logoKey,
  pausedAt: restaurant.pausedAt,
  isDemo: restaurant.isDemo
};

/**
 * The restaurants an account reaches on the owner surface, by name, for the
 * `/dashboard` chooser: its memberships, or for an admin, who holds none and is
 * an owner of every restaurant, the whole table.
 */
export async function restaurantChoicesFor(account: { id: string; role?: string | null }) {
  if (isAdmin(account)) {
    return db.select(CHOICE_COLUMNS).from(restaurant).orderBy(asc(restaurant.name));
  }
  return db
    .select(CHOICE_COLUMNS)
    .from(restaurantMember)
    .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
    .where(eq(restaurantMember.userId, account.id))
    .orderBy(asc(restaurant.name));
}

/** The same restaurants, narrowed for the layout's switcher so the admin rule above stays the only one. */
export async function restaurantsFor(account: { id: string; role?: string | null }) {
  const rows = await restaurantChoicesFor(account);
  return rows.map(({ id, name, slug }) => ({ id, name, slug }));
}

/**
 * The signed-in account, if it may use the owner surface at all: an owner, or
 * an admin, who is an owner of every restaurant. Which restaurant is a separate
 * question (`requireMembership`).
 */
export function ownerAccount(event: Pick<RequestEvent, 'locals' | 'url'>): SessionUser {
  const { user } = event.locals;
  // `pathname`, not the whole URL: inside a form action the query string is
  // the action marker, not the page's own.
  if (!user) redirect(302, loginUrlFor(event.url.pathname));
  if (!isAdmin(user) && user.role !== 'owner') error(403, 'This area is for restaurant owners.');
  return user;
}

/**
 * The restaurant an owner-facing route is looking at, verified. For an owner
 * the membership lookup is the whole authorization; for an admin the role is,
 * so the slug only has to exist.
 */
export async function requireMembership(event: RequestEvent, slug: string) {
  const account = ownerAccount(event);

  const [row] = isAdmin(account)
    ? await db
        .select({ rest: restaurant })
        .from(restaurant)
        .where(eq(restaurant.slug, slug))
        .limit(1)
    : await db
        .select({ rest: restaurant })
        .from(restaurantMember)
        .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
        .where(and(eq(restaurantMember.userId, account.id), eq(restaurant.slug, slug)))
        .limit(1);

  // The same 404 whether the restaurant does not exist or is not theirs.
  if (!row) error(404, 'That restaurant was not found.');
  // Parsed here, once, as `restaurantFromParams` does for the admin's pages.
  return { ...row.rest, redemption: modeOf(row.rest.redemption) };
}
