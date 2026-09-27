import { asc } from 'drizzle-orm';
import { restaurantOf } from '$lib/server/access';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { failedSendCounts } from '$lib/server/retries';
import type { LayoutServerLoad } from './$types';

/** The band above every restaurant page. `failedSends` rides the rail on every tab. */
export const load: LayoutServerLoad = async ({ locals, params }) => {
  const rest = restaurantOf({ locals, params });

  const [failedSends, restaurants] = await Promise.all([
    failedSendCounts(rest.id).then((counts) => counts.get(rest.id) ?? 0),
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
