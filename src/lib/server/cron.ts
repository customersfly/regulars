import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { isEmailConfigured } from './email/resend';
import { WATCHES, checkJobHealth, recordJobSuccess, type JobName } from './job-health';
import { bearerToken, secretMatches } from './secrets';

/**
 * One scheduled job's request from the `customersfly-cron` Worker (the adapter
 * regenerates the app's Worker entry, so there is no `scheduled` export here).
 * Guarded by a bearer key alone: the routes sit outside the prefixes the hooks
 * guard, and the CSRF check covers only form content types. `work` gets the
 * public origin its links must point at and returns the run summary, which is
 * logged and answered.
 */
export async function runCronJob(
  job: JobName,
  { request, url }: { request: Request; url: URL },
  work: (origin: string) => Promise<object>
): Promise<Response> {
  if (!env.CRON_SECRET) {
    // Unconfigured rather than unauthorized, so the cron logs say which it is.
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), env.CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Before anything is claimed: a claim without a working provider settles
  // `failed`, and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  const started = Date.now();
  const result = await work(url.origin);

  // The heartbeat and this job's turn in the ring. Both non-throwing, and
  // recorded only after the work and past the guards, so a deployment that
  // cannot send never looks alive.
  await Promise.all([recordJobSuccess(job, url.origin), checkJobHealth(WATCHES[job], url.origin)]);

  const summary = { ok: true as const, ms: Date.now() - started, ...result };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
}
