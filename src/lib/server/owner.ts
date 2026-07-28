import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { isAdmin } from './auth';
import { db } from './db';
import { restaurant } from './db/schema';
import { loginUrlFor } from './redirect';

/**
 * The signed-in owner's own restaurant.
 *
 * This is the only place an owner-facing route learns which restaurant it is
 * looking at, and the id comes from the session — **never from the request**.
 * That is what makes those pages and their actions safe: there is nothing in a
 * form for a crafted post to point at somebody else's restaurant.
 *
 * Lives here rather than in a route file because `/dashboard` is no longer one
 * page — its siblings cannot import from each other.
 */
export async function requireOwnerRestaurant(event: RequestEvent) {
  const { user: signedIn } = event.locals;
  // `pathname`, not the whole URL: inside a form action `event.url` carries the
  // action in its query string ('/dashboard?/rotateStaff'), which is not
  // somewhere to send anyone back to. The path alone is right either way.
  if (!signedIn) redirect(302, loginUrlFor(event.url.pathname));
  // Admins have their own area and no restaurant of their own.
  if (isAdmin(signedIn)) redirect(302, '/admin');
  if (signedIn.role !== 'owner') error(403, 'This area is for restaurant owners.');
  if (!signedIn.restaurantId) error(403, "This account isn't linked to a restaurant yet.");

  const [row] = await db
    .select()
    .from(restaurant)
    .where(eq(restaurant.id, signedIn.restaurantId))
    .limit(1);
  if (!row) error(404, 'That restaurant no longer exists.');
  return row;
}
