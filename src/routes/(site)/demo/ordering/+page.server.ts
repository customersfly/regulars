import { demoProgress } from '#lib/components/demo/steps.js';
import { demoVisit, orderingGift } from '#lib/server/demo.js';
import type { PageServerLoad } from './$types';

/**
 * Where the demo's online door lands, since the made-up restaurant has no ordering site. The
 * gift and its code are read from the visitor's offer, never written here: they must be the
 * ones in the message.
 */
export const load: PageServerLoad = async ({ cookies }) => {
  const { restaurant, visitor } = await demoVisit(cookies);
  return {
    restaurantName: restaurant.name,
    accent: restaurant.accent,
    gift: await orderingGift(restaurant, visitor),
    progress: demoProgress(visitor),
    // Only the online door's tap; a gift spent at the counter caused none of this.
    tapped: Boolean(visitor?.clickedAt),
    token: visitor?.token ?? null,
  };
};
