import { error, redirect } from '@sveltejs/kit';
import { isAdmin } from '$lib/server/auth';
import { restaurantChoicesFor } from '$lib/server/access';
import { EMPTY_ACTIVITY, restaurantActivity } from '$lib/server/restaurant-activity';
import type { PageServerLoad } from './$types';

// The chooser: one restaurant redirects straight through.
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

  // After the redirects, deliberately: this summarises every restaurant, and
  // most accounts only pass through here.
  const activity = await restaurantActivity();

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
        // The week's total is summed in the template from this series, not sent beside it.
        signupDays: seen.signupDays
      };
    })
  };
};
