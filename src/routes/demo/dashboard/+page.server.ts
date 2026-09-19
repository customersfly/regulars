import {
  DEMO_OFFER_COOKIE,
  DEMO_SLUG,
  demoVisitor,
  ensureDemoRestaurant,
  purgeDemoData
} from '$lib/server/demo';
import { demoDashboardStats } from '$lib/server/demo-stats';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await purgeDemoData();
  const rest = await ensureDemoRestaurant();

  // Live demo activity (everything is ≤7 days old thanks to the purge),
  // layered on top of the seeded baseline constants
  const stats = await demoDashboardStats(rest);

  // Visitor's own activity, for the "That's you" rows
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
    visitor
  };
};
