import { firstName } from '#lib/guest-name.js';
import { demoProgress } from '#lib/components/demo/steps.js';
import { demoMessages, demoVisit } from '#lib/server/demo.js';
import type { PageServerLoad } from './$types';

/**
 * The visitor's welcome, composed exactly as it was sent to them, then the messages a real
 * guest would get later as previews. Without a cookie, a sample for the sample guest.
 */
export const load: PageServerLoad = async ({ cookies, url }) => {
  const { restaurant, visitor } = await demoVisit(cookies);
  const messages = await demoMessages(restaurant, visitor, url.origin);
  return {
    restaurantName: restaurant.name,
    name: visitor ? firstName(visitor.name) : null,
    progress: demoProgress(visitor),
    token: visitor?.token ?? null,
    ...messages,
  };
};
