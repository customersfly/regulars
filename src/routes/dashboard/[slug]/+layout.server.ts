import { isAdmin } from '$lib/server/auth';
import { requireMembership, restaurantsFor } from '$lib/server/membership';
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
  const { user } = event.locals;

  // Together rather than in sequence: `restaurantsFor` returns only what the
  // signed-in account may reach anyway, so it depends on nothing the check
  // produces and reveals nothing if the check is about to fail. Sequencing
  // them would put a second Neon round trip in front of every navigation
  // inside the dashboard.
  //
  // `?? { id: '' }` rather than a non-null assertion: `Promise.all` evaluates
  // both arguments before either runs, so a bare `user!.id` would throw a
  // TypeError for a signed-out visitor *before* `requireMembership` could
  // redirect them to the login page. The empty id matches nothing, and the
  // redirect still wins the race it is now allowed to enter.
  const [restaurant, restaurants] = await Promise.all([
    requireMembership(event, event.params.slug),
    restaurantsFor(user ?? { id: '' })
  ]);

  return {
    // `logoKey` and `pausedAt` are here rather than on each page because the
    // header band that carries them belongs to the layout: the restaurant's
    // mark and whether it is sending are true of every tab, and a pause
    // announced only on Results is a pause an owner meets on Campaigns
    // without warning.
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      logoKey: restaurant.logoKey,
      paused: restaurant.pausedAt !== null,
      // The band says "Demo" rather than "Live" for it: its Results are
      // generated figures, and a live chip over them claims otherwise.
      demo: restaurant.isDemo
    },
    // Only worth a switcher when there is something to switch to.
    restaurants: restaurants.length > 1 ? restaurants : [],
    // An admin gets a way back to the restaurant's admin page from here.
    admin: isAdmin(user)
  };
};
