import { error, redirect } from '@sveltejs/kit';
import { isAdmin } from '$lib/server/auth';
import { ownerAccount, restaurantChoicesFor } from '$lib/server/membership';
import { EMPTY_ACTIVITY, restaurantActivity } from '$lib/server/setup-state';
import { formatAge } from '$lib/server/time';
import type { PageServerLoad } from './$types';

// The chooser: one restaurant redirects straight through; an admin always has
// the choice, since `restaurantChoicesFor` lists every restaurant for them.
export const load: PageServerLoad = async (event) => {
  const user = ownerAccount(event);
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
        // Formatted server-side, so the browser never re-derives it against its own clock.
        lastSignup:
          seen.lastSignupAgeSeconds === null ? null : formatAge(seen.lastSignupAgeSeconds),
        // The week's total is summed in the template from this series, not sent beside it.
        signupDays: seen.signupDays
      };
    })
  };
};
