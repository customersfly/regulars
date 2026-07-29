import { membershipsFor, requireMembership } from '$lib/server/membership';
import type { LayoutServerLoad } from './$types';

/**
 * Verifies the restaurant in the URL belongs to whoever is asking, once per
 * navigation, and hands the children a restaurant they can trust.
 *
 * This does **not** protect the actions underneath it — a POST to a child's
 * form action does not run a parent layout load. Every action calls
 * `requireMembership` itself for exactly that reason.
 */
export const load: LayoutServerLoad = async (event) => {
  const restaurant = await requireMembership(event, event.params.restaurantId);
  const restaurants = await membershipsFor(event.locals.user!.id);

  return {
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
    // Only worth a switcher when there is something to switch to.
    restaurants: restaurants.length > 1 ? restaurants : []
  };
};
