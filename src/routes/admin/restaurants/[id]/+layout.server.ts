import { asc } from 'drizzle-orm';
import { restaurantOf } from '$lib/server/access';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { countFailedSends } from '$lib/server/retries';
import type { LayoutServerLoad } from './$types';

/** The band above every restaurant page. `failedSends` rides the rail on every tab. */
export const load: LayoutServerLoad = async ({ locals, params }) => {
  // `restaurantOf` reads locals, which SvelteKit cannot track: without reading
  // the param, opening another restaurant on this route would reuse this data.
  void params.id;
  const rest = restaurantOf(locals);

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
