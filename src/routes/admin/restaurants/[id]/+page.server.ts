import { and, asc, eq } from 'drizzle-orm';
import { restaurantOf } from '#lib/server/access.js';
import { db } from '#lib/server/db/index.js';
import { restaurantMember, user } from '#lib/server/db/schema.js';
import { isPlacesConfigured } from '#lib/server/places.js';
import { SETUP_CHECKS, setupGaps } from '#lib/server/setup-state.js';
import type { PageServerLoad } from './$types';

/** The page's writes are the remote forms in `restaurant.remote.ts`. */
export const load: PageServerLoad = async (event) => {
  const row = restaurantOf(event);

  const owners = await db
    .select({ id: user.id, email: user.email, name: user.name })
    .from(restaurantMember)
    .innerJoin(user, eq(user.id, restaurantMember.userId))
    .where(and(eq(restaurantMember.restaurantId, row.id), eq(user.role, 'owner')))
    .orderBy(asc(user.email));

  return {
    restaurant: row,
    owners,
    // The same call the list makes, so the two pages agree on "ready".
    setup: setupGaps({ ...row, hasOwner: owners.length > 0 }),
    // A component cannot import `#lib/server`, so the list travels with the data.
    setupChecks: SETUP_CHECKS,
    placesEnabled: isPlacesConfigured(),
    timezones: Intl.supportedValuesOf('timeZone')
  };
};
