import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { purgeDemoData } from '$lib/server/demo';
import { isEmailConfigured } from '$lib/server/email/resend';
import { WATCHES, alertAgedOut, checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { refreshReviewCounts } from '$lib/server/reviews';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import { runSequence } from '$lib/server/sequence';
import { AGE_OUT_BAND_MS } from '$lib/server/stages';
import type { RequestHandler } from './$types';

/**
 * The hourly message sequence, called by the `customersfly-cron` Worker (the
 * adapter regenerates the app's Worker entry, so there is no `scheduled`
 * export here). Guarded by a bearer key alone: the route sits outside the
 * prefixes the hooks guard, and the CSRF check covers only form content types.
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!env.CRON_SECRET) {
    // Unconfigured rather than unauthorized, so the cron logs say which it is.
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), env.CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Before anything is claimed: a claim without a working provider marks every
  // due offer failed, and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  // Three jobs share one request. The sequence's referral stages (invites and
  // rewards) spend the same units and the same clock as the two it had, so the
  // arithmetic below is unchanged by them. The wall clock (~90-100s the cron Worker's
  // fetch allows) is the binding constraint: the sequence stops itself at
  // SEQUENCE_DEADLINE_MS and the review refresh takes ~5-10s after it. The
  // subrequest total (~920 against a 10,000 ceiling) is bookkeeping.
  const started = Date.now();
  const { reminders, reviewRequests, referralInvites, rewards } = await runSequence(url.origin);

  // Guests who aged out unsent leave no row to find later. Non-throwing: the
  // mail has gone out, and reporting on it must not turn that into a 500.
  await alertAgedOut(
    {
      reminders: reminders.agedOut ?? 0,
      reviewRequests: reviewRequests.agedOut ?? 0,
      referralInvites: referralInvites.agedOut ?? 0,
      bandHours: Math.round(AGE_OUT_BAND_MS / 3_600_000)
    },
    url.origin
  );

  // The opportunistic purge calls in the demo routes stay: previews have no cron.
  await purgeDemoData();

  // Last: metered API calls that must not delay the sends, and it swallows
  // its own failures rather than throwing into a run that has delivered mail.
  const reviews = await refreshReviewCounts();

  // The heartbeat and this job's turn in the ring. Recorded only after the
  // work and past the guards above, so a deployment that cannot send never
  // looks alive. Both are non-throwing.
  await Promise.all([
    recordJobSuccess('sequence', url.origin),
    checkJobHealth(WATCHES['sequence'], url.origin)
  ]);

  const summary = {
    ok: true as const,
    ms: Date.now() - started,
    reminders,
    reviewRequests,
    referralInvites,
    rewards,
    reviews
  };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
