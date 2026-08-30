import { error, redirect } from '@sveltejs/kit';
import { isAdmin } from '$lib/server/auth';
import { restaurantChoicesFor } from '$lib/server/membership';
import { loginUrlFor } from '$lib/server/redirect';
import { EMPTY_ACTIVITY, restaurantActivity } from '$lib/server/setup-state';
import { formatAge } from '$lib/server/time';
import type { PageServerLoad } from './$types';

/**
 * Which restaurant, when an account may have several.
 *
 * Not a page so much as a fork. One restaurant is overwhelmingly the common
 * case and should never see a chooser — it redirects straight through, so the
 * owner of a single restaurant experiences exactly what they did before this
 * route existed. Only somebody who genuinely has a choice is asked to make one.
 * An admin always has the choice: `restaurantChoicesFor` lists every restaurant
 * for them, since they are an owner of each on this surface.
 *
 * What a chooser owes, once it is shown at all, is enough of each restaurant to
 * choose *between* them. A name and a slug is a menu; the mark, the week's
 * signups and whether it is sending is a page somebody can read. That is the
 * whole of what this load adds — deliberately not the setup checklist, which is
 * what an admin does *to* a restaurant and belongs to the console.
 */
export const load: PageServerLoad = async (event) => {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url.pathname));
  const admin = isAdmin(user);
  if (!admin && user.role !== 'owner') {
    error(403, 'This area is for restaurant owners.');
  }

  const restaurants = await restaurantChoicesFor(user);
  if (restaurants.length === 0) {
    // An empty list means two different things. For an owner it is their
    // account: nobody has linked them to a restaurant. For an admin it is the
    // system: no restaurants exist yet — "not linked" would be a wrong
    // sentence about an account that is never linked to anything, so they go
    // where restaurants are created instead.
    if (admin) redirect(302, '/admin');
    error(403, "This account isn't linked to a restaurant yet.");
  }
  if (restaurants.length === 1) redirect(302, `/dashboard/${restaurants[0].slug}`);

  // Sequential, and this is the one place in the app that prefers it: both
  // redirects above are the common case, and `restaurantActivity` summarises
  // every restaurant CustomersFly has. Running it alongside the list would buy
  // a few milliseconds for the account that stays on this page and charge two
  // grouped scans to every owner who is only passing through it.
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
        // A boolean rather than the instant, matching the dashboard layout:
        // what every surface asks of `pausedAt` is whether it is set.
        paused: r.pausedAt !== null,
        vips: seen.vips,
        clicks: seen.clicks,
        // Formatted here because `formatAge` is server-only, and shipping the
        // instant would have the browser re-derive it against a different
        // clock — the same reason the admin list hands over a finished string.
        lastSignup:
          seen.lastSignupAgeSeconds === null ? null : formatAge(seen.lastSignupAgeSeconds),
        // One point per local day, zero-filled and fixed-length, so index `n`
        // means the same distance from today on every card. The week's total
        // is summed in the template from this series rather than sent beside
        // it: two numbers for one series is how a caption ends up
        // contradicting the drawing above it.
        signupDays: seen.signupDays
      };
    })
  };
};
