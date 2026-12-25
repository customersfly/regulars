import { error, redirect } from '@sveltejs/kit';
import { reachableRestaurants } from '#lib/server/dashboard.js';
import { requireUser } from '#lib/server/guards.js';
import { restaurantCards } from '#lib/server/restaurants.js';
import type { PageServerLoad } from './$types';

/**
 * The chooser. An owner with one restaurant goes straight to it; several, or an admin, pick
 * here. A load rather than a query: the redirect must happen before anything renders.
 */
export const load: PageServerLoad = async () => {
  const user = requireUser();
  const admin = user.role === 'admin';
  const reachable = await reachableRestaurants(user);
  if (reachable.length === 0) {
    if (admin) redirect(302, '/admin');
    error(403, 'This account is not linked to a restaurant yet. Ask whoever set it up to add you.');
  }
  if (reachable.length === 1 && !admin) redirect(302, `/dashboard/${reachable[0].slug}`);
  return { admin, restaurants: await restaurantCards(reachable.map((r) => r.id)) };
};
