import { isAdmin } from '$lib/server/auth';
import { requireMembership, restaurantsFor } from '$lib/server/membership';
import type { LayoutServerLoad } from './$types';

/**
 * Verifies the restaurant in the URL belongs to whoever is asking. This does
 * not protect the actions underneath: a POST runs no parent layout load, so
 * every action calls `requireMembership` itself.
 */
export const load: LayoutServerLoad = async (event) => {
  const { user } = event.locals;

  // `?? { id: '' }`, not `user!.id`: `Promise.all` evaluates both arguments
  // first, so a bare assertion would throw for a signed-out visitor before
  // `requireMembership` could redirect them.
  const [restaurant, restaurants] = await Promise.all([
    requireMembership(event, event.params.slug),
    restaurantsFor(user ?? { id: '' })
  ]);

  return {
    // The header band is the layout's, so what it carries is loaded here.
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      logoKey: restaurant.logoKey,
      paused: restaurant.pausedAt !== null,
      demo: restaurant.isDemo
    },
    // Only worth a switcher when there is something to switch to.
    restaurants: restaurants.length > 1 ? restaurants : [],
    // An admin gets a way back to the restaurant's admin page from here.
    admin: isAdmin(user)
  };
};
