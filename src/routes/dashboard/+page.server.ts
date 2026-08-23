import { error, redirect } from '@sveltejs/kit';
import { isAdmin } from '$lib/server/auth';
import { restaurantsFor } from '$lib/server/membership';
import { loginUrlFor } from '$lib/server/redirect';
import type { PageServerLoad } from './$types';

/**
 * Which restaurant, when an account may have several.
 *
 * Not a page so much as a fork. One restaurant is overwhelmingly the common
 * case and should never see a chooser — it redirects straight through, so the
 * owner of a single restaurant experiences exactly what they did before this
 * route existed. Only somebody who genuinely has a choice is asked to make one.
 * An admin always has the choice: `restaurantsFor` lists every restaurant for
 * them, since they are an owner of each on this surface.
 */
export const load: PageServerLoad = async (event) => {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url.pathname));
  if (!isAdmin(user) && user.role !== 'owner') {
    error(403, 'This area is for restaurant owners.');
  }

  const restaurants = await restaurantsFor(user);
  if (restaurants.length === 0) error(403, "This account isn't linked to a restaurant yet.");
  if (restaurants.length === 1) redirect(302, `/dashboard/${restaurants[0].slug}`);

  return { restaurants };
};
