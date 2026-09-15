import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import {
  DEMO_OFFER_COOKIE,
  DEMO_SLUG,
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
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let visitor = null;
  if (token) {
    const [row] = await db
      .select({ offer, customer })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(eq(offer.token, token))
      .limit(1);
    if (row) {
      visitor = {
        name: row.customer.name,
        clickedAt: row.offer.clickedAt,
        redeemedAt: row.offer.redeemedAt
      };
    }
  }

  return {
    restaurantName: rest.name,
    // The replay link is a route, so it comes from the constant the route is
    // built from rather than being written out again.
    demoSlug: DEMO_SLUG,
    stats,
    visitor
  };
};
