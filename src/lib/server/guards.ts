import { error, redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { and, eq } from 'drizzle-orm';
import type { SessionUser } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { restaurant, restaurantMember, type Restaurant } from '#lib/server/db/schema.js';

/**
 * Who may do what. Every load, endpoint and remote function on a signed-in surface calls one
 * of these first; the hook only resolves the session. A slug or id comes in as a validated
 * argument, never read from the calling page's params.
 */

const NOT_FOUND = 'That restaurant was not found.';

/** The signed-in user. Signed out, a page goes to sign in and a remote call gets a 401. */
export function requireUser(): SessionUser {
  // The event itself, not `url` destructured: inside a remote query reading `url` throws.
  const event = getRequestEvent();
  return signedIn(event.locals.user, event);
}

/** The signed-in admin; anyone else signed in gets a 403. */
export function requireAdmin(): SessionUser {
  return admin(requireUser());
}

/** The restaurant at `slug`, for one of its owners or an admin. Anyone else gets the same 404. */
export async function requireRestaurant(slug: string): Promise<Restaurant> {
  return found(await restaurantFor(requireUser(), { slug }));
}

/** The restaurant with `id`, for the admin console. */
export async function requireRestaurantById(id: string): Promise<Restaurant> {
  return found(await restaurantFor(requireAdmin(), { id }));
}

/** The guards' decisions, apart from the request so specs can call them directly. */
export function signedIn(
  user: SessionUser | null,
  request: { url: URL; isRemoteRequest: boolean },
): SessionUser {
  if (user) return user;
  // A remote call has no page to send back to; the page that made it can.
  if (request.isRemoteRequest) {
    error(401, 'Your session has expired. Reload the page and sign in again.');
  }
  redirect(302, loginUrl(request.url));
}

export function admin(user: SessionUser): SessionUser {
  if (user.role !== 'admin') error(403, 'This area is for administrators.');
  return user;
}

/** A restaurant the user reaches: every one for an admin, their memberships for an owner. */
export async function restaurantFor(
  user: SessionUser,
  where: { slug: string } | { id: string },
): Promise<Restaurant | undefined> {
  const match = 'slug' in where ? eq(restaurant.slug, where.slug) : eq(restaurant.id, where.id);
  if (user.role === 'admin') {
    const [row] = await db().select().from(restaurant).where(match).limit(1);
    return row;
  }
  const [row] = await db()
    .select({ restaurant })
    .from(restaurantMember)
    .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
    .where(and(eq(restaurantMember.userId, user.id), match))
    .limit(1);
  return row?.restaurant;
}

function found(row: Restaurant | undefined): Restaurant {
  if (!row) error(404, NOT_FOUND);
  return row;
}

/** `/login?next=...` returning to `target`, without form-action markers such as `?/save`. */
export function loginUrl(target: URL): string {
  const params = new URLSearchParams(target.search);
  // Copied first: deleting while iterating skips the next key.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const key of [...params.keys()]) {
    if (key.startsWith('/')) params.delete(key);
  }
  const search = params.size ? `?${params}` : '';
  const path = `${target.pathname}${search}`;
  return path === '/' ? '/login' : `/login?next=${encodeURIComponent(path)}`;
}

const PARSE_BASE = new URL('https://next.invalid');

/**
 * A `next` value if it is a path on this site, else null. The prefix checks alone are not
 * enough: the URL parser drops tabs and newlines, so "/\t/evil.example" is "//evil.example".
 */
export function safeNext(target: string | null | undefined): string | null {
  if (!target?.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) return null;
  try {
    return new URL(target, PARSE_BASE).origin === PARSE_BASE.origin ? target : null;
  } catch {
    return null;
  }
}
