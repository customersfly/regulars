import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { purgeDemoData } from '$lib/server/demo';
import { isEmailConfigured } from '$lib/server/email/resend';
import { alertAgedOut, checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { refreshReviewCounts } from '$lib/server/reviews';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import { runBirthdays } from '$lib/server/birthdays';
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
  // Four jobs share one request now, and none of them can see the others'
  // budgets, so the arithmetic lives here. The broadcast endpoint documents its
  // own the same way; this one had nothing until the birthday automation
  // roughly doubled the bill.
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
  //   sequence     SEQUENCE_BUDGET(96) units x ~4, where an email leg is one
  //                unit and a text two, + one due query per pass, and a pass
  //                continues on a single claim — so up to ~98 of them, not
  //                one per page                                          ~480
  //   demo purge                                                          2
  //   birthdays    1 list + BIRTHDAY_BATCH(60) budget units x ~4.5, where a
  //                recipient on both channels costs two units + ~8 per
  //                restaurant it actually works, ~1 per one already done ~280
  //   reviews      reviews.ts BATCH(25) x (1 Places call + writes)        ~75
  //   heartbeat    2, plus up to 2 alert mails they can each send           4
  //                                                                     ≈ 840
  //
  // **Wall clock**, against the ~100s edge timeout on the cron Worker's fetch:
  //   sequence     SEQUENCE_DEADLINE_MS, its own stop                    35s
  //   birthdays    BIRTHDAY_DEADLINE_MS, its own stop                    30s
  //   reviews      ~25 sequential API calls, unpaced and undeadlined   5-10s
  //                                                                  ≈ 75-80s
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
  // can spend a unit a pass for most of a run. That worst case is ~98 queries
  // rather than the ~7 a full page each time would cost.
  //
  // Which is also why those two queries have indexes of their own
  // (`offer_unredeemed_issued_idx`, `offer_redeemed_idx`). They are global —
  // no restaurant named — so nothing keyed on `restaurant_id` serves them, and
  // unindexed they were a scan and a sort of the whole offer history *per
  // pass*, taken out of the same 35 seconds the sends need. A subrequest is
  // only the floor of what a query costs.
  //
  // So ~840 against 10,000, and ~75-80s against the fetch timeout: **the wall
  // clock is the binding constraint, and the subrequest column is bookkeeping.**
  // That is worth stating plainly because the batch sizes above were all
  // originally derived from the old subrequest ceiling, and one of them no
  // longer needs to be. `SEQUENCE_BUDGET` survives the correction on its own
  // merits and by luck: 96 units is 32 both-channel guests, which at `GAP_MS`
  // is 32 seconds — its 35-second deadline. Raising it without raising that
  // deadline would buy nothing at all.
  //
  // Which is where the room now is, if this job is ever asked to drain faster:
  // time, not subrequests. The three deadlines sum to ~80s of a limit that is
  // ~90-100s, so the next increment is small and has to come from somewhere —
  // moving the birthday job to its own schedule (it is the only one here that
  // does not have to share the sequence's hour), or accepting that a cohort
  // drains over more ticks. The review refresh remains the one with no ceiling
  // of its own, so it is still where an unbounded surprise would come from.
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

  // The birthday automation rides this tick rather than owning a schedule.
  // Hourly is exactly what it needs — each restaurant becomes due when its own
  // local clock reaches the send hour, so one job covers every timezone — and
  // a third cron would mean a third heartbeat and a third party to the
  // dead-man's switch, which is currently a clean pair watching each other.
  //
  // Non-throwing by construction, for the same reason the review refresh below
  // is: a birthday failure must never cost a guest the reminder this endpoint
  // exists to send.
  const birthdays = await runBirthdays(url.origin);

  // Phase 2's scheduled job takes the demo purge over (spec §8). The
  // opportunistic calls in the demo routes stay: preview deployments have no
  // cron pointed at them, and without those their demo data would never expire.
  await purgeDemoData();

  // Last on purpose. It makes metered API calls, and nothing it does may delay
  // or endanger the sends above — so it also swallows its own failures rather
  // than throwing into a run that has already delivered mail.
  const reviews = await refreshReviewCounts();

  // The heartbeat, and this job's turn to watch the other one. Both are
  // non-throwing — a failed check must not turn a completed run into a 500 —
  // write different rows, and don't depend on each other's result, so they
  // run together rather than costing two round trips in series. Recorded
  // only after the work, and only past the guards above, so a deployment
  // that cannot actually send never looks alive.
  await Promise.all([
    recordJobSuccess('sequence', url.origin),
    checkJobHealth('broadcast-drain', url.origin)
  ]);

  const summary = {
    ok: true as const,
    ms: Date.now() - started,
    reminders,
    reviewRequests,
    birthdays,
    reviews
  };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
