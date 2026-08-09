import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { restaurant } from './db/schema';

/**
 * Which restaurant an `/admin/restaurants/[id]/…` page is about.
 *
 * Any restaurant, since the `/admin` guard in `+layout.server.ts` already ran —
 * that is the whole authorization story for these routes. What this exists to
 * enforce instead is that the id comes from the route, so no action anywhere
 * under the prefix is tempted to read one from a request body.
 *
 * `timezone` is here because every offer date an admin sees must be formatted
 * in the restaurant's zone, `isDemo` because the exports refuse to run for the
 * demo restaurant, `codePrefix` because the composer's SMS budget counts the
 * offer code that carries it, `avgCheckCents` because a campaign's revenue
 * prices the redemptions with no check rung up against it, `pausedAt` because a
 * paused restaurant sends nothing and every page that reports what is going out
 * has to say so, and `googleReviewUrl` because without one the review-request
 * stage cannot send at all.
 */
export async function restaurantFromParams(event: RequestEvent) {
  const id = event.params.id ?? '';
  const [row] = await db
    .select({
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      timezone: restaurant.timezone,
      codePrefix: restaurant.codePrefix,
      avgCheckCents: restaurant.avgCheckCents,
      pausedAt: restaurant.pausedAt,
      googleReviewUrl: restaurant.googleReviewUrl,
      isDemo: restaurant.isDemo
    })
    .from(restaurant)
    .where(eq(restaurant.id, id))
    .limit(1);
  if (!row) error(404, 'That restaurant no longer exists.');
  return row;
}

/**
 * The demo restaurant's guests are real people who signed up through the
 * marketing site, and `purgeDemoData` erases them after eight days. A CSV is
 * the one path by which that data would outlive the purge, so the exports
 * refuse — consistent with the standing rule on `restaurant.isDemo` that every
 * export excludes it.
 */
export function assertExportable(rest: { isDemo: boolean }) {
  if (rest.isDemo) {
    error(403, 'The demo restaurant is excluded from exports.');
  }
}

/**
 * A filename for an export. The slug is `SLUG_RE`-validated on the way in —
 * lowercase, digits and single hyphens — so it cannot carry a quote or a
 * newline into the content-disposition header, and needs no escaping here.
 */
export function exportFilename(rest: { slug: string }, what: string): string {
  return `customersfly-${rest.slug}-${what}.csv`;
}
