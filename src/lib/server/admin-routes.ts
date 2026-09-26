import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { isAdmin, type SessionUser } from './auth';
import { csvResponse } from './csv';
import { db } from './db';
import { restaurant } from './db/schema';
import { requirePartner } from './partners';
import { loginUrlFor } from './redirect';
import { modeOf } from '$lib/redemption';

/**
 * The signed-in account, if it is an administrator. Signed out goes to log in;
 * any other role gets a 403 rather than a login redirect, which would loop for
 * a signed-in owner.
 */
export function adminAccount(event: Pick<RequestEvent, 'locals' | 'url'>): SessionUser {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url));
  if (!isAdmin(user)) error(403, 'This area is for CustomersFly administrators.');
  return user;
}

/**
 * Which restaurant an `/admin/restaurants/[id]/…` page is about, as its whole
 * row. The `/admin` guard is the authorization; this enforces that the id comes
 * from the route, never a request body.
 */
export async function restaurantFromParams(event: Pick<RequestEvent, 'params'>) {
  const [row] = await db
    .select()
    .from(restaurant)
    .where(eq(restaurant.id, event.params.id ?? ''))
    .limit(1);
  if (!row) error(404, 'That restaurant no longer exists.');
  // Parsed here, once: every page below words its figures by the doors.
  return { ...row, redemption: modeOf(row.redemption) };
}

/** The partner code an `…/qr/partners/[key]/…` route is about, looked up inside its restaurant. */
export async function partnerFromParams(event: Pick<RequestEvent, 'params'>) {
  const rest = await restaurantFromParams(event);
  return { rest, partner: await requirePartner(rest.id, event.params.key ?? '') };
}

type AdminRestaurant = Awaited<ReturnType<typeof restaurantFromParams>>;

/**
 * An export of the route's restaurant, as `customersfly-{slug}-{what}.csv`. The
 * slug is `SLUG_RE`-validated, so the filename needs no escaping for the header.
 * The demo is refused: its guests are real people, purged after eight days, and
 * a CSV is the one path by which that data would outlive the purge.
 */
export async function restaurantCsv(
  event: Pick<RequestEvent, 'params'>,
  what: string,
  rowsFor: (rest: AdminRestaurant) => Promise<string[][]>
): Promise<Response> {
  const rest = await restaurantFromParams(event);
  if (rest.isDemo) error(403, 'The demo restaurant is excluded from exports.');
  return csvResponse(`customersfly-${rest.slug}-${what}.csv`, await rowsFor(rest));
}
