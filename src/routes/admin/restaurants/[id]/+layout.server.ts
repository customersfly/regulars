import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { countFailedSends } from '$lib/server/retries';
import type { LayoutServerLoad } from './$types';

/**
 * The restaurant every `/admin/restaurants/[id]/…` page is about, for the band
 * above all of them. Authorization is the `/admin` guard; this adds nothing to
 * it. Sub-pages keep their own `restaurantFromParams` call: the export
 * endpoints beneath them run no layout load. `failedSends` is here because the
 * rail carries its count on every tab.
 */
export const load: LayoutServerLoad = async (event) => {
  const [row] = await db
    .select({
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      logoKey: restaurant.logoKey,
      // Fills the band's monogram tile with the restaurant's own ink.
      accent: restaurant.accent,
      pausedAt: restaurant.pausedAt,
      isDemo: restaurant.isDemo
    })
    .from(restaurant)
    .where(eq(restaurant.id, event.params.id))
    .limit(1);
  if (!row) error(404, 'That restaurant no longer exists.');

  const [failedSends, restaurants] = await Promise.all([
    countFailedSends(row.id),
    // The switcher's list.
    db
      .select({ id: restaurant.id, name: restaurant.name, slug: restaurant.slug })
      .from(restaurant)
      .orderBy(asc(restaurant.name))
  ]);

  return { restaurant: row, failedSends, restaurants };
};
