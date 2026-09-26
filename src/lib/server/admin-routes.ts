import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { restaurant } from './db/schema';
import { findPartner } from './partners';
import { modeOf } from '$lib/redemption';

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
  const partner = await findPartner(rest.id, event.params.key ?? '');
  if (!partner) error(404, 'There is no partner code with that name.');
  return { rest, partner };
}

/**
 * The demo's guests are real people, purged after eight days; a CSV is the one
 * path by which that data would outlive the purge.
 */
export function assertExportable(rest: { isDemo: boolean }) {
  if (rest.isDemo) {
    error(403, 'The demo restaurant is excluded from exports.');
  }
}

/** A filename for an export. The slug is `SLUG_RE`-validated, so it needs no escaping for the header. */
export function exportFilename(rest: { slug: string }, what: string): string {
  return `customersfly-${rest.slug}-${what}.csv`;
}
