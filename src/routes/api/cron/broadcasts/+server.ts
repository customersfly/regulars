import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { runDueBroadcasts } from '$lib/server/broadcast-drain';
import { isEmailConfigured } from '$lib/server/email/resend';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import type { RequestHandler } from './$types';

/**
 * Draining broadcast runs, driven from outside every two minutes.
 *
 * Its own route rather than a branch of `/api/cron/messages`, for two reasons:
 * it gets a fresh subrequest budget, which is what the batch size is derived
 * from, and a slow broadcast can never delay the hourly sequence. The two
 * schedules are both triggers on the same `customersfly-cron` worker — see
 * decisions.md, "A broadcast is a run, and the run names the claim".
 *
 * The guards below are the same three the hourly endpoint documents, for the
 * same reasons, and deliberately repeated rather than shared: an endpoint that
 * claims sends should say what it requires at the top of its own file.
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!env.CRON_SECRET) {
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), env.CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Before anything is claimed: claiming without a working provider would mark
  // every recipient failed, and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  const started = Date.now();
  const broadcasts = await runDueBroadcasts(url.origin);

  const summary = { ok: true as const, ms: Date.now() - started, broadcasts };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
