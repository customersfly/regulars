import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { countFailedSends } from '$lib/server/retries';
import type { LayoutServerLoad } from './$types';

/**
 * The restaurant every `/admin/restaurants/[id]/…` page is about, loaded once
 * for the band above all of them.
 *
 * Authorization is still the `/admin` guard in the console's own
 * `+layout.server.ts`; this adds nothing to it. What it adds is *identity*:
 * before this, each sub-page opened with a grey back link naming the
 * restaurant and nothing else, so which restaurant was being edited was a fact
 * the admin carried between pages themselves.
 *
 * The sub-pages keep their own `restaurantFromParams` call rather than reading
 * this through `parent()`, deliberately: the export endpoints under these
 * routes run no layout load at all, and their specs build request events by
 * hand. One indexed lookup is a cheaper price than a load that only works when
 * a parent happens to have run.
 *
 * `failedSends` is here and not on the overview page because the rail carries
 * its count on every tab — an admin reading a guest list should see that three
 * messages to those guests never arrived.
 */
export const load: LayoutServerLoad = async (event) => {
  const [row] = await db
    .select({
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      logoKey: restaurant.logoKey,
      pausedAt: restaurant.pausedAt,
      isDemo: restaurant.isDemo
    })
    .from(restaurant)
    .where(eq(restaurant.id, event.params.id))
    .limit(1);
  if (!row) error(404, 'That restaurant no longer exists.');

  const [failedSends, restaurants] = await Promise.all([
    countFailedSends(row.id),
    // The switcher's list. Name and slug only: it is a jump list, and every
    // other fact about a restaurant belongs to the page it opens.
    db
      .select({ id: restaurant.id, name: restaurant.name, slug: restaurant.slug })
      .from(restaurant)
      .orderBy(asc(restaurant.name))
  ]);

  return { restaurant: row, failedSends, restaurants };
};
