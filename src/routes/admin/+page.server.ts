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
  // `checkJobHealth` here is the last alert trigger, and the only one that
  // fires when *every* schedule has stopped — the ring of cross-checks in the
  // cron endpoints needs at least one of them still running. Non-throwing, so a
  // broken check can never 500 this page.
  //
  // It rides along in this Promise.all rather than gating it: the check writes
  // only `alerted_at`, and `jobHealth()` reads only `last_success_at`, so
  // there is nothing for the two to disagree about and no reason to pay a
  // second round trip for the ordering.
  //
  // New queries go before those two, never after: the trailing entries are the
  // ones nobody destructures, and that has to stay visible at a glance.
  const [restaurants, members, activity, failed, agedOutReminders, agedOutReviews, jobs] =
    await Promise.all([
      db
        .select({
          id: restaurant.id,
          name: restaurant.name,
          slug: restaurant.slug,
          logoKey: restaurant.logoKey,
          pausedAt: restaurant.pausedAt,
          isDemo: restaurant.isDemo,
          // Read for the setup state rather than for display — a restaurant
          // missing any of these still works, just quietly less well.
          redemption: restaurant.redemption,
          orderingUrl: restaurant.orderingUrl,
          address: restaurant.address,
          googleReviewUrl: restaurant.googleReviewUrl,
          contactEmail: restaurant.contactEmail
        })
        .from(restaurant)
        .orderBy(asc(restaurant.name)),
      // One query for every restaurant's people, folded in memory below. Only
      // whether each restaurant has an owner is wanted here — who they are is the
      // restaurant's own page, which is also where they are invited and removed —
      // so this reads the two columns that answer it and no identities at all.
      db
        .select({
          role: user.role,
          restaurantId: restaurantMember.restaurantId
        })
        .from(restaurantMember)
        .innerJoin(user, eq(user.id, restaurantMember.userId))
        .orderBy(asc(user.email)),
      restaurantActivity(),
      // One grouped count for the whole list, so each card can carry the one
      // alarm number without a query per restaurant.
      failedSendCounts(),
      // Guests who reached the end of the sequence's window unsent. Recomputed
      // here rather than read from anywhere: the run that noticed only ever wrote
      // it to a log line, and re-deriving with the same function the sender uses
      // is what keeps this page and the job from disagreeing about the rule.
      // A day's band rather than the run's three hours — this is a page somebody
      // opens occasionally, not a tick.
      //
      // Caught rather than allowed to reject, and this is the one query here that
      // needs it: it is much the heaviest — four joins and two anti-joins over
      // `offer`, which grows with every guest — while everything else on this page
      // reads a handful of rows. A `Promise.all` rejects as a whole, so a
      // statement timeout on this one alone would 500 the page that is the *last*
      // trigger of the dead-man's switch, precisely when somebody is opening it to
      // find out why nothing is sending. `runSequence` guards the same call for
      // the same reason. `null` is not zero: the card says nothing rather than
      // claiming nothing was lost.
      countAgedOut('reminder', new Date(), 24 * 3_600_000).catch(agedOutUnknown('reminder')),
      countAgedOut('review-request', new Date(), 24 * 3_600_000).catch(
        agedOutUnknown('review-request')
      ),
      jobHealth(),
      // Every job, driven by JOBS rather than named here: this is the trigger
      // that fires when the schedules are all down together, so it is the one
      // place that must not fall behind a job somebody added to the ring.
      ...(Object.keys(JOBS) as JobName[]).map((job) => checkJobHealth(job, url.origin))
    ]);

  return {
    jobs,
    agedOut: { reminders: agedOutReminders, reviewRequests: agedOutReviews },
    restaurants: restaurants.map((r) => {
      const hasOwner = members.some((m) => m.restaurantId === r.id && m.role === 'owner');
      const seen = activity.get(r.id) ?? EMPTY_ACTIVITY;
      return {
        ...r,
        // Derived here rather than in the template so the list and the detail
        // page cannot reach different verdicts from the same row.
        setup: setupGaps({ ...r, hasOwner }),
        failedSends: failed.get(r.id) ?? 0,
        // Each field named rather than spread: the age is the one that needs
        // formatting, and a rest-spread would carry a future fourth field
        // through raw without anyone noticing it had been missed.
        //
        // Formatted here because `formatAge` is server-only, and shipping the
        // instant would have the browser re-derive it against a different
        // clock — the same reason `jobHealth` hands over a finished string.
        activity: {
          vips: seen.vips,
          clicks: seen.clicks,
          lastSignup:
            seen.lastSignupAgeSeconds === null ? null : formatAge(seen.lastSignupAgeSeconds),
          // Purely a reading cue — the card stops muting the last-signup line
          // so the eye lands on it. Nothing alerts, nothing is counted, and
          // the threshold is not a rule anybody is asked to act on: it exists
          // because "340 VIPs" and "last signup 3 months ago" are the same
          // row, and the first number is the one that draws the eye.
          quiet: seen.lastSignupAgeSeconds !== null && seen.lastSignupAgeSeconds > QUIET_SECONDS,
          // Already one point per local day, zero-filled and fixed-length, so
          // the card draws it as it arrives. The total is summed in the
          // component rather than sent alongside: two numbers for one series is
          // how a caption ends up disagreeing with the line above it.
          signupDays: seen.signupDays
        }
      };
    })
  };
};
