import {
  DEMO_OFFER_COOKIE,
  DEMO_SLUG,
  demoVisitor,
  ensureDemoRestaurant,
  purgeDemoData
} from '$lib/server/demo';
import { dashboardStats } from '$lib/server/dashboard-stats';
import { demoProgress } from '$lib/components/demo/steps';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await purgeDemoData();
  const rest = await ensureDemoRestaurant();

  // Live demo activity (everything is at most a week old thanks to the purge),
  // with the generated baseline laid over it.
  const stats = await dashboardStats(rest);

  // The visitor's own activity, for the "That's you" rows. Picked field by
  // field: the row also carries the unsubscribe token, a credential.
  const own = await demoVisitor(rest.id, cookies.get(DEMO_OFFER_COOKIE));
  const visitor = own
    ? { name: own.name, clickedAt: own.clickedAt, redeemedAt: own.redeemedAt }
    : null;

  return {
    restaurantName: rest.name,
    // The replay link is a route, so it comes from the constant the route is
    // built from rather than being written out again.
    demoSlug: DEMO_SLUG,
    stats,
    visitor,
    progress: demoProgress(visitor)
  };
};
