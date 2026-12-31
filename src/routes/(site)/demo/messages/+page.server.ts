import { firstName } from '#lib/guest-name.js';
import { demoProgress } from '#lib/components/demo/steps.js';
import { demoMessages, demoVisit } from '#lib/server/demo.js';
import type { PageServerLoad } from './$types';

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
