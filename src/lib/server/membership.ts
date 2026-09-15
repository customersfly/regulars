import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { isAdmin } from './auth';
import { db } from './db';
import { restaurant, restaurantMember } from './db/schema';
import { loginUrlFor } from './redirect';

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

/** The restaurants an account can reach, for the picker and the switcher. */
export async function membershipsFor(userId: string) {
  return db
    .select(CHOICE_COLUMNS)
    .from(restaurantMember)
    .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
    .where(eq(restaurantMember.userId, userId))
    .orderBy(asc(restaurant.name));
}

/**
 * The restaurants an account reaches on the owner surface, for the `/dashboard`
 * chooser. An admin holds no memberships and is an owner of every restaurant,
 * so the answer is the whole table. Same shape as `membershipsFor`.
 */
export async function restaurantChoicesFor(account: { id: string; role?: string | null }) {
  if (!isAdmin(account)) return membershipsFor(account.id);
  return db.select(CHOICE_COLUMNS).from(restaurant).orderBy(asc(restaurant.name));
}

/** The same restaurants, narrowed for the layout's switcher so the admin rule above stays the only one. */
export async function restaurantsFor(account: { id: string; role?: string | null }) {
  const rows = await restaurantChoicesFor(account);
  return rows.map(({ id, name, slug }) => ({ id, name, slug }));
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
 * The restaurant an owner-facing route is looking at, verified. For an owner
 * the membership lookup is the whole authorization; for an admin the role is,
 * so the slug only has to exist.
 */
export async function requireMembership(event: RequestEvent, slug: string) {
  const { user: signedIn } = event.locals;
  // `pathname`, not the whole URL: inside a form action the query string is
  // the action marker, not the page's own.
  if (!signedIn) redirect(302, loginUrlFor(event.url.pathname));
  const admin = isAdmin(signedIn);
  if (!admin && signedIn.role !== 'owner') error(403, 'This area is for restaurant owners.');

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

  // The same 404 whether the restaurant does not exist or is not theirs.
  if (!row) error(404, 'That restaurant was not found.');
  return row.rest;
}
