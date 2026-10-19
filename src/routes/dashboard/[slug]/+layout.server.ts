import { restaurantChoicesFor, restaurantOf } from '#lib/server/access.js';
import { isAdmin } from '#lib/server/auth.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, params }) => {
  const restaurant = restaurantOf({ locals, params });
  const choices = await restaurantChoicesFor(locals.user!);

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
    restaurants:
      choices.length > 1 ? choices.map(({ id, name, slug }) => ({ id, name, slug })) : [],
    // An admin gets a way back to the restaurant's admin page from here.
    admin: isAdmin(locals.user)
  };
};
