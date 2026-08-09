import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { runBirthdays } from '$lib/server/birthdays';
import { isEmailConfigured } from '$lib/server/email/resend';
import { WATCHES, checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import type { RequestHandler } from './$types';

/**
 * The birthday automation, driven from outside once an hour.
 *
 * It rode the sequence's tick until it was moved here, and the reason it moved
 * is wall clock rather than anything it does wrong: the hourly invocation was
 * spending ~80 seconds of a ~90-100s fetch timeout across four jobs, so the
 * sequence could not be given more of the hour while this one shared it. Both
 * jobs now own their invocation and their own deadline (decisions.md §25).
 *
 * Still hourly, which is not incidental. Each restaurant becomes due when *its*
 * local clock passes `BIRTHDAY_SEND_HOUR`, so an hourly job is what lets one
 * schedule serve every timezone; daily would serve exactly one. It runs at :37,
 * the far side of the hour from the sequence's :07.
 *
 * ## What this invocation may spend
 *
 * Alone in its request now, so the sums are short:
 *
 *   subrequests  1 list + BIRTHDAY_BATCH(200) budget units x ~4.5, where a
 *                recipient on both channels costs two units, + ~8 per
 *                restaurant it actually works                        ≈ 950
 *                                                            of 10,000
 *   wall clock   BIRTHDAY_DEADLINE_MS, its own stop                    60s
 *                                                            of ~90-100s
 *
 * The 30-40s of clock left over is deliberate and cheap: a truncated run
 * resumes on the next hourly tick, still inside the same local day, because
 * `claimDailyRun` records the day rather than the send.
 *
 * The guards below are the same three the other two cron endpoints document,
 * for the same reasons, and deliberately repeated rather than shared: an
 * endpoint that claims sends should say what it requires at the top of its own
 * file.
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!env.CRON_SECRET) {
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), env.CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Before anything is claimed: claiming without a working provider would mark
  // every due guest failed, and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  const started = Date.now();
  const birthdays = await runBirthdays(url.origin);

  // The heartbeat, and this job's place in the ring — it watches the drain, the
  // charge the sequence used to hold. Both calls are non-throwing, write
  // different rows, and don't depend on each other's result, so they run
  // together rather than costing two round trips in series. Recorded only after
  // the work, and only past the guards above, so a deployment that cannot
  // actually send never looks alive.
  await Promise.all([
    recordJobSuccess('birthdays', url.origin),
    checkJobHealth(WATCHES.birthdays, url.origin)
  ]);

  const summary = { ok: true as const, ms: Date.now() - started, birthdays };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
