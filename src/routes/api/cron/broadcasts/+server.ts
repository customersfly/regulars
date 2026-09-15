import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { runDueBroadcasts } from '$lib/server/broadcast-drain';
import { isEmailConfigured } from '$lib/server/email/resend';
import { WATCHES, checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import type { RequestHandler } from './$types';

/**
 * Draining broadcast runs, driven from outside once a minute. Its own route
 * so it gets a fresh subrequest budget and a slow broadcast never delays the
 * hourly sequence. See docs/decisions.md, "A broadcast is a campaign_run".
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!env.CRON_SECRET) {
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
  const broadcasts = await runDueBroadcasts(url.origin);

  // The heartbeat and this job's turn in the ring. Both non-throwing, and
  // recorded only after the work and past the guards, so a deployment that
  // cannot send never looks alive.
  await Promise.all([
    recordJobSuccess('broadcast-drain', url.origin),
    checkJobHealth(WATCHES['broadcast-drain'], url.origin)
  ]);

  const summary = { ok: true as const, ms: Date.now() - started, broadcasts };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
