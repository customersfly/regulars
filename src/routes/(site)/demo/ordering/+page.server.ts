import { demoProgress } from '#lib/components/demo/steps.js';
import { demoVisit, orderingGift } from '#lib/server/demo.js';
import type { PageServerLoad } from './$types';

/** Where the demo's online door lands. The gift comes from the visitor's offer, to match their message. */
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
