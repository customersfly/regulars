import { asc } from 'drizzle-orm';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { countFailedSends } from '$lib/server/retries';
import type { LayoutServerLoad } from './$types';

/**
 * The restaurant every `/admin/restaurants/[id]/…` page is about, for the band
 * above all of them and for the pages' own use. Authorization is the `/admin`
 * guard; this adds nothing to it. Sub-pages keep their own
 * `restaurantFromParams` call for what they load and do: the export endpoints
 * beneath them run no layout load. `failedSends` is here because the rail
 * carries its count on every tab.
 */
export const load: LayoutServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);

  const [failedSends, restaurants] = await Promise.all([
    countFailedSends(rest.id),
    // The switcher's list.
    db
      .select({ id: restaurant.id, name: restaurant.name, slug: restaurant.slug })
      .from(restaurant)
      .orderBy(asc(restaurant.name))
  ]);

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      slug: rest.slug,
      timezone: rest.timezone,
      redemption: rest.redemption,
      isDemo: rest.isDemo,
      logoKey: rest.logoKey,
      // Fills the band's monogram tile with the restaurant's own ink.
      accent: rest.accent,
      pausedAt: rest.pausedAt
    },
    failedSends,
    restaurants
  };
};
