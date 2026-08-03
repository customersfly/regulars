import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { purgeDemoData } from '$lib/server/demo';
import { isEmailConfigured } from '$lib/server/email/resend';
import { checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { refreshReviewCounts } from '$lib/server/reviews';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import { runBirthdays } from '$lib/server/birthdays';
import { runSequence } from '$lib/server/sequence';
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
  // **Subrequests**, against Cloudflare's ~1000 per invocation:
  //   sequence     2 due queries + 30 recipients x 4 (claim, re-check, send,
  //                settle), doubled to ~10 when the stage also texts    ~302
  //   demo purge                                                          2
  //   birthdays    1 list + BIRTHDAY_BATCH(60) budget units x ~4.5, where a
  //                recipient on both channels costs two units + ~8 per
  //                restaurant it actually works, ~1 per one already done ~280
  //   reviews      reviews.ts BATCH(25) x (1 Places call + writes)        ~75
  //   heartbeat    2, plus up to 2 alert mails they can each send           4
  //                                                                     ≈ 660
  //
  // **Wall clock**, against the ~100s edge timeout on the cron Worker's fetch:
  //   sequence     60 sends x GAP_MS(500) when both stages text          30s
  //   birthdays    BIRTHDAY_DEADLINE_MS, its own stop                    30s
  //   reviews      ~25 sequential API calls, unpaced and undeadlined   5-10s
  //                                                                  ≈ 65-70s
  //
  // The birthday term holds at a fixed ceiling because its budget is charged in
  // *cost* rather than recipients — a texting restaurant spends two units a
  // guest — so turning texts on shortens its batch instead of doubling its
  // bill. The sequence has no such lever: its `BATCH` is per kind, so both
  // stages texting really is double, which is where the ≈200 of new headroom
  // went. Adding a fifth job means moving one out rather than redoing the sums.
  //
  // So about half of each, and the recipient terms are the capped ones. Raising
  // any of the three batch sizes, or adding a fifth job, means redoing this —
  // and the review refresh is the one with no ceiling of its own, so it is
  // where an unbounded surprise would come from. If this ever gets tight, the
  // birthday job is the piece that can move to its own schedule: it is the only
  // one here that does not have to share the sequence's hour.
  const started = Date.now();
  const { reminders, reviewRequests } = await runSequence(url.origin);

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
