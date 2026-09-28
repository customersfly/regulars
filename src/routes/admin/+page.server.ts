import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { JOBS, type JobName, checkJobHealth, jobHealth } from '$lib/server/jobs';
import { failedSendCounts } from '$lib/server/retries';
import { countAgedOut } from '$lib/server/stages';
import { EMPTY_ACTIVITY, restaurantActivity } from '$lib/server/dashboard';
import { setupGaps } from '$lib/server/setup-state';
import { logError } from '$lib/server/log';
import { DAY_MS } from '$lib/wall-clock';
import type { PageServerLoad } from './$types';

/** How long without a signup before the list stops muting the date. */
const QUIET_SECONDS = 30 * 24 * 3_600;

/** How far back the health strip counts guests who aged out of the sequence unsent. */
const AGED_OUT_BAND_MS = DAY_MS;

/** Logs a failed age-out count and reports it as unknown, never as zero. */
const agedOutUnknown = (kind: string) => (e: unknown) => {
  logError(`admin: could not count ${kind} age-out`, e);
  return null;
};

export const load: PageServerLoad = async ({ url }) => {
  // `checkJobHealth` here is the last alert trigger, the only one that fires
  // when every schedule has stopped. Non-throwing, so it can never 500 this
  // page. New queries go before the trailing undestructured entries, never after.
  const now = new Date();
  const [
    restaurants,
    owners,
    activity,
    failed,
    [reminders, reviewRequests, referralInvites],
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
      .selectDistinct({ restaurantId: restaurantMember.restaurantId })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .where(eq(user.role, 'owner')),
    restaurantActivity(),
    // One grouped count for the whole list, not a query per restaurant.
    failedSendCounts(),
    // Guests who aged out of the sequence's window unsent, over a day's band.
    // Caught rather than allowed to reject: this is much the heaviest query
    // here, and a timeout on it would 500 the page that is the last
    // trigger of the dead-man's switch. `null` is unknown, not zero.
    Promise.all(
      (['reminder', 'review-request', 'referral-invite'] as const).map((kind) =>
        countAgedOut(kind, now, AGED_OUT_BAND_MS).catch(agedOutUnknown(kind))
      )
    ),
    jobHealth(),
    // Driven by JOBS rather than named here, so a job added to the ring is checked too.
    ...(Object.keys(JOBS) as JobName[]).map((job) => checkJobHealth(job, url.origin))
  ]);

  const owned = new Set(owners.map((o) => o.restaurantId));

  const listed = restaurants.map((r) => {
    const hasOwner = owned.has(r.id);
    const seen = activity.get(r.id) ?? EMPTY_ACTIVITY;
    return {
      ...r,
      // The same call the detail page makes, so the two agree on "ready".
      setup: setupGaps({ ...r, hasOwner }),
      failedSends: failed.get(r.id) ?? 0,
      activity: {
        vips: seen.vips,
        clicks: seen.clicks,
        lastSignup: seen.lastSignup,
        // A reading cue only: nothing alerts on it.
        quiet: seen.lastSignupAgeSeconds !== null && seen.lastSignupAgeSeconds > QUIET_SECONDS,
        // The total is summed in the component, so a caption cannot disagree with its series.
        signupDays: seen.signupDays
      }
    };
  });

  return {
    jobs,
    agedOut: { reminders, reviewRequests, referralInvites },
    // Whoever needs the admin first: failed sends, then setup gaps, then the
    // rest, the demo last. Stable, so each band keeps the query's name order.
    restaurants: listed.sort((a, b) => attention(a) - attention(b))
  };
};

/** Where a restaurant sits in the list; lower is sooner. */
function attention(r: { failedSends: number; setup: { kind: string } }): number {
  if (r.failedSends > 0) return 0;
  if (r.setup.kind === 'gaps') return 1;
  return r.setup.kind === 'demo' ? 3 : 2;
}
