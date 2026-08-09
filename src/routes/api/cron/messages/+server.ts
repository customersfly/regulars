import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { purgeDemoData } from '$lib/server/demo';
import { isEmailConfigured } from '$lib/server/email/resend';
import { WATCHES, alertAgedOut, checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { refreshReviewCounts } from '$lib/server/reviews';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import { AGE_OUT_BAND_MS, runSequence } from '$lib/server/sequence';
import type { RequestHandler } from './$types';

/**
 * The scheduled sequence, driven from outside.
 *
 * This is an HTTP endpoint rather than a Workers `scheduled()` handler because
 * adapter-cloudflare regenerates the worker entry on every build and offers no
 * way to add exports to it — see decisions.md, "The schedule is a separate Worker". The `customersfly-cron`
 * worker calls this hourly.
 *
 * Authentication is a plain API key in an Authorization header. Nothing else
 * guards it: SvelteKit's CSRF check only covers form content types, and the
 * route sits outside the /admin and /account prefixes the hooks guard.
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!env.CRON_SECRET) {
    // Unconfigured rather than unauthorized: the deployment cannot run the
    // sequence at all, and saying so plainly is what makes that visible in the
    // cron worker's logs instead of looking like a bad key.
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), env.CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Checked before anything is claimed. A claim is a promise to send, and
  // claiming without a working provider would mark every due offer failed —
  // and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  // ## What this invocation may spend
  //
  // Three jobs share one request, and none of them can see the others' budgets,
  // so the arithmetic lives here. The birthday automation used to be a fourth
  // and now owns its own schedule — which is where the sequence's new deadline
  // came from, and the whole reason it moved (decisions.md §25).
  //
  // Both terms below assume the worst case a restaurant can put us in: every
  // automation on both channels. A text costs its stage roughly double — the
  // claim, send and settle again, plus two rate-limit upserts for the spend
  // caps — and both stages run both legs for the same guest.
  //
  // **Subrequests.** The ceiling here is *not* the ~1000 this file used to cite:
  // Cloudflare retired that in February 2026, and the paid-plan default is
  // 10,000 per invocation, raisable to 10M via a `limits` block neither Worker
  // sets. (The free plan is 50, which this deployment cannot be on — a single
  // sequence tick spends several hundred and has been running in production.)
  // The sum is kept because it is still how a job that has quietly become
  // unbounded shows up, and because a query is not free just because it is not
  // scarce — but it is no longer what any of these ceilings are *for*:
  //   sequence     SEQUENCE_BUDGET(168) units x ~4, where an email leg is one
  //                unit and a text two, + one due query per pass, and a pass
  //                continues on a single claim — so up to ~170 of them, not
  //                one per page                                          ~840
  //   demo purge                                                          2
  //   reviews      reviews.ts BATCH(25) x (1 Places call + writes)        ~75
  //   heartbeat    2, plus up to 2 alert mails they can each send, plus
  //                the age-out alert                                       5
  //                                                                     ≈ 920
  //
  // **Wall clock**, against the ~90-100s the cron Worker's fetch allows:
  //   sequence     SEQUENCE_DEADLINE_MS, its own stop                    60s
  //   reviews      ~25 sequential API calls, unpaced and undeadlined   5-10s
  //                                                                  ≈ 65-70s
  //
  // Both send jobs now hold a fixed ceiling because both charge their budget in
  // *cost* rather than recipients — a texting recipient spends two units — so
  // turning texts on shortens the batch instead of doubling the bill. The
  // sequence gained that lever along with its drain loop: it no longer sends
  // one page per kind and stops, so what bounds it is this budget rather than
  // the page size (decisions.md §25).
  //
  // The sequence's query term is the one that surprises: passes are bounded by
  // its budget, not by its page size, because a page only has to claim one row
  // to earn another. A restaurant whose daily texts are spent leaves its own
  // rows owed and — being the oldest — at the front of every page, so a stage
  // can spend a unit a pass for most of a run. That worst case is ~170 queries
  // rather than the ~12 a full page each time would cost.
  //
  // Which is also why those two queries have indexes of their own
  // (`offer_unredeemed_issued_idx`, `offer_redeemed_idx`). They are global —
  // no restaurant named — so nothing keyed on `restaurant_id` serves them, and
  // unindexed they were a scan and a sort of the whole offer history *per
  // pass*, taken out of the same 60 seconds the sends need. A subrequest is
  // only the floor of what a query costs.
  //
  // So ~920 against 10,000, and ~65-70s against the fetch timeout: **the wall
  // clock is the binding constraint, and the subrequest column is bookkeeping.**
  //
  // That distinction is what the extra 25 seconds came from. The budget is set
  // to bite just *before* the clock, as it always was — 168 units is 56
  // both-channel guests, and 56 guests at two paced legs each is 56 of the 60
  // seconds. Honesty the old comment lacked: at real provider latency a leg
  // costs nearer 0.85s than 0.5s, so in practice **the deadline stops this run
  // before the budget does, in every channel mix**. The budget is a ceiling on
  // cost, not a prediction of throughput, and 168 is chosen so it never becomes
  // what binds by accident.
  //
  // Room left, if this is ever asked to drain faster still: the review refresh
  // is the one job here with no ceiling of its own, so it is both where an
  // unbounded surprise would come from and the next thing that would have to
  // grow one. Beyond that the answer is another schedule, as the birthday job
  // now has.
  const started = Date.now();
  const { reminders, reviewRequests } = await runSequence(url.origin);

  // Guests who reached the end of the window unsent, which is the one failure
  // in this endpoint that leaves no row anywhere to find later. Raised here
  // rather than inside `runSequence` because this is where alerting lives, and
  // non-throwing for the reason everything after the send is: the mail has gone
  // out, and nothing about reporting on it may turn that into a 500.
  await alertAgedOut(
    {
      reminders: reminders.agedOut ?? 0,
      reviewRequests: reviewRequests.agedOut ?? 0,
      bandHours: Math.round(AGE_OUT_BAND_MS / 3_600_000)
    },
    url.origin
  );

  // Phase 2's scheduled job takes the demo purge over (spec §8). The
  // opportunistic calls in the demo routes stay: preview deployments have no
  // cron pointed at them, and without those their demo data would never expire.
  await purgeDemoData();

  // Last on purpose. It makes metered API calls, and nothing it does may delay
  // or endanger the sends above — so it also swallows its own failures rather
  // than throwing into a run that has already delivered mail.
  const reviews = await refreshReviewCounts();

  // The heartbeat, and this job's turn in the ring — it watches whichever job
  // `WATCHES` assigns it. Both calls are
  // non-throwing — a failed check must not turn a completed run into a 500 —
  // write different rows, and don't depend on each other's result, so they
  // run together rather than costing two round trips in series. Recorded
  // only after the work, and only past the guards above, so a deployment
  // that cannot actually send never looks alive.
  await Promise.all([
    recordJobSuccess('sequence', url.origin),
    checkJobHealth(WATCHES['sequence'], url.origin)
  ]);

  const summary = {
    ok: true as const,
    ms: Date.now() - started,
    reminders,
    reviewRequests,
    reviews
  };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
