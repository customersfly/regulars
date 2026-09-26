import { runDueBroadcasts } from '$lib/server/broadcast-drain';
import { runCronJob } from '$lib/server/cron';
import type { RequestHandler } from './$types';

/**
 * Draining broadcast runs, driven from outside once a minute. Its own route
 * so it gets a fresh subrequest budget and a slow broadcast never delays the
 * hourly sequence. See docs/decisions.md, "A broadcast is a campaign_run".
 */
export const POST: RequestHandler = (event) =>
  runCronJob('broadcast-drain', event, async (origin) => ({
    broadcasts: await runDueBroadcasts(origin)
  }));
