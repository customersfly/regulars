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
  // Together rather than in sequence: `membershipsFor` returns only the
  // signed-in account's own restaurants, so it depends on nothing the check
  // produces and reveals nothing if the check is about to fail. Sequencing
  // them would put a second Neon round trip in front of every navigation
  // inside the dashboard.
  //
  // `?? ''` rather than a non-null assertion: `Promise.all` evaluates both
  // arguments before either runs, so a bare `user!.id` would throw a
  // TypeError for a signed-out visitor *before* `requireMembership` could
  // redirect them to the login page. The empty id matches nothing, and the
  // redirect still wins the race it is now allowed to enter.
  const [restaurant, restaurants] = await Promise.all([
    requireMembership(event, event.params.restaurantId),
    membershipsFor(event.locals.user?.id ?? '')
  ]);

  return {
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
    // Only worth a switcher when there is something to switch to.
    restaurants: restaurants.length > 1 ? restaurants : []
  };
};
