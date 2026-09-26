import { runCronJob } from '$lib/server/cron';
import { purgeDemoData } from '$lib/server/demo';
import { alertAgedOut } from '$lib/server/job-health';
import { refreshReviewCounts } from '$lib/server/reviews';
import { runSequence } from '$lib/server/sequence';
import { AGE_OUT_BAND_HOURS } from '$lib/server/stages';
import type { RequestHandler } from './$types';

/**
 * The hourly message sequence. Three jobs share one request. The sequence's
 * referral stages (invites and rewards) spend the same units and the same clock
 * as the two it had, so the arithmetic below is unchanged by them. The wall
 * clock (~90-100s the cron Worker's fetch allows) is the binding constraint:
 * the sequence stops itself at SEQUENCE_DEADLINE_MS and the review refresh
 * takes ~5-10s after it. The subrequest total (~920 against a 10,000 ceiling)
 * is bookkeeping.
 */
export const POST: RequestHandler = (event) =>
  runCronJob('sequence', event, async (origin) => {
    const { reminders, reviewRequests, referralInvites, rewards } = await runSequence(origin);

    // Guests who aged out unsent leave no row to find later. Non-throwing: the
    // mail has gone out, and reporting on it must not turn that into a 500.
    await alertAgedOut(
      {
        reminders: reminders.agedOut ?? 0,
        reviewRequests: reviewRequests.agedOut ?? 0,
        referralInvites: referralInvites.agedOut ?? 0,
        bandHours: AGE_OUT_BAND_HOURS
      },
      origin
    );

    // The opportunistic purge calls in the demo routes stay: previews have no cron.
    await purgeDemoData();

    // Last: metered API calls that must not delay the sends, and it swallows
    // its own failures rather than throwing into a run that has delivered mail.
    const reviews = await refreshReviewCounts();

    return { reminders, reviewRequests, referralInvites, rewards, reviews };
  });
