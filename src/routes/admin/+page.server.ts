import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { JOBS, type JobName, checkJobHealth, jobHealth } from '$lib/server/job-health';
import { failedSendCounts } from '$lib/server/retries';
import { countAgedOut } from '$lib/server/sequence';
import { EMPTY_ACTIVITY, restaurantActivity, setupGaps } from '$lib/server/setup-state';
import { formatAge } from '$lib/server/time';
import type { PageServerLoad } from './$types';

/** How long without a signup before the list stops muting the date. */
const QUIET_SECONDS = 30 * 24 * 3_600;

/** Logs a failed age-out count and reports it as unknown, never as zero. */
const agedOutUnknown = (kind: string) => (e: unknown) => {
  console.error(`admin: could not count ${kind} age-out: ${e instanceof Error ? e.message : e}`);
  return null;
};

export const load: PageServerLoad = async ({ url }) => {
  // `checkJobHealth` here is the last alert trigger, the only one that fires
  // when every schedule has stopped. Non-throwing, so it can never 500 this
  // page. New queries go before the trailing undestructured entries, never after.
  const [
    restaurants,
    members,
    activity,
    failed,
    agedOutReminders,
    agedOutReviews,
    agedOutInvites,
    jobs
  ] = await Promise.all([
    db
      .select({
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        logoKey: restaurant.logoKey,
        // Fills the card's monogram tile with the restaurant's own ink.
        accent: restaurant.accent,
        pausedAt: restaurant.pausedAt,
        isDemo: restaurant.isDemo,
        // Read for the setup state rather than for display.
        redemption: restaurant.redemption,
        orderingUrl: restaurant.orderingUrl,
        address: restaurant.address,
        googleReviewUrl: restaurant.googleReviewUrl,
        contactEmail: restaurant.contactEmail
      })
      .from(restaurant)
      .orderBy(asc(restaurant.name)),
    // Only whether each restaurant has an owner is wanted here, so no identities are read.
    db
      .select({
        role: user.role,
        restaurantId: restaurantMember.restaurantId
      })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .orderBy(asc(user.email)),
    restaurantActivity(),
    // One grouped count for the whole list, not a query per restaurant.
    failedSendCounts(),
    // Guests who aged out of the sequence's window unsent, over a day's band.
    // Caught rather than allowed to reject: this is much the heaviest query
    // here, and a timeout on it would 500 the page that is the last
    // trigger of the dead-man's switch. `null` is unknown, not zero.
    countAgedOut('reminder', new Date(), 24 * 3_600_000).catch(agedOutUnknown('reminder')),
    countAgedOut('review-request', new Date(), 24 * 3_600_000).catch(
      agedOutUnknown('review-request')
    ),
    countAgedOut('referral-invite', new Date(), 24 * 3_600_000).catch(
      agedOutUnknown('referral-invite')
    ),
    jobHealth(),
    // Driven by JOBS rather than named here, so a job added to the ring is checked too.
    ...(Object.keys(JOBS) as JobName[]).map((job) => checkJobHealth(job, url.origin))
  ]);

  return {
    jobs,
    agedOut: {
      reminders: agedOutReminders,
      reviewRequests: agedOutReviews,
      referralInvites: agedOutInvites
    },
    restaurants: restaurants.map((r) => {
      const hasOwner = members.some((m) => m.restaurantId === r.id && m.role === 'owner');
      const seen = activity.get(r.id) ?? EMPTY_ACTIVITY;
      return {
        ...r,
        // The same call the detail page makes, so the two agree on "ready".
        setup: setupGaps({ ...r, hasOwner }),
        failedSends: failed.get(r.id) ?? 0,
        // Formatted here because `formatAge` is server-only, and the browser
        // would re-derive an instant against a different clock.
        activity: {
          vips: seen.vips,
          clicks: seen.clicks,
          lastSignup:
            seen.lastSignupAgeSeconds === null ? null : formatAge(seen.lastSignupAgeSeconds),
          // A reading cue only: nothing alerts on it.
          quiet: seen.lastSignupAgeSeconds !== null && seen.lastSignupAgeSeconds > QUIET_SECONDS,
          // The total is summed in the component, so a caption cannot disagree with its series.
          signupDays: seen.signupDays
        }
      };
    })
  };
};
