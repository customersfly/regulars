import { hasSignups, reachableRestaurants } from '#lib/server/dashboard.js';
import { requireRestaurant, requireUser } from '#lib/server/guards.js';
import type { LayoutServerLoad } from './$types';

/**
 * The band above every dashboard page: the restaurant, the others to switch to, whether the
 * viewer is an admin, and whether Results has a range to offer yet. `restaurant` and `admin`
 * are also what the phone menu reads from page data.
 */
export const load: LayoutServerLoad = async ({ params }) => {
  const user = requireUser();
  const [r, reachable] = await Promise.all([
    requireRestaurant(params.slug),
    reachableRestaurants(user),
  ]);
  return {
    restaurant: {
      id: r.id,
      name: r.name,
      slug: r.slug,
      logoKey: r.logoKey,
      paused: r.pausedAt !== null,
      isDemo: r.isDemo,
    },
    // Only worth a switcher when there is somewhere to switch to.
    restaurants: reachable.length > 1 ? reachable : [],
    admin: user.role === 'admin',
    // The demo's figures are generated, so it always has a range.
    ranged: r.isDemo || (await hasSignups(r.id)),
  };
};
