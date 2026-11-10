import { error, redirect } from '@sveltejs/kit';
import { isAdmin } from '#lib/server/auth.js';
import { restaurantChoicesFor } from '#lib/server/access.js';
import { EMPTY_ACTIVITY, restaurantActivity } from '#lib/server/dashboard.js';
import type { PageServerLoad } from './$types';

// The chooser. One restaurant, owner's or admin's, goes straight through.
export const load: PageServerLoad = async ({ locals }) => {
  const user = locals.user!;
  const admin = isAdmin(user);

  const restaurants = await restaurantChoicesFor(user);
  if (restaurants.length === 0) {
    // For an admin an empty list means no restaurants exist yet.
    if (admin) redirect(302, '/admin');
    error(403, "This account isn't linked to a restaurant yet.");
  }
  if (restaurants.length === 1) redirect(302, `/dashboard/${restaurants[0].slug}`);

  const activity = await restaurantActivity({ ids: restaurants.map((r) => r.id) });

  return {
    admin,
    restaurants: restaurants.map((r) => {
      const seen = activity.get(r.id) ?? EMPTY_ACTIVITY;
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        logoKey: r.logoKey,
        isDemo: r.isDemo,
        paused: r.pausedAt !== null,
        vips: seen.vips,
        clicks: seen.clicks,
        lastSignup: seen.lastSignup,
        signupDays: seen.signupDays
      };
    })
  };
};
