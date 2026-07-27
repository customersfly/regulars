/**
 * customersfly-cron — the schedules, and nothing else.
 *
 * The app itself cannot carry a cron trigger: adapter-cloudflare regenerates
 * its worker entry on every build and offers no way to add a `scheduled`
 * export, so the schedule has to live somewhere the adapter doesn't touch.
 * See docs/decisions.md, "The schedule is a separate Worker".
 *
 * Two schedules now, at two endpoints: the message sequence hourly, and
 * broadcast runs every two minutes. Both are just a POST — all the work happens
 * behind the endpoint, and this only decides when.
 *
 * Deliberately has no database, no bindings and no imports from the app.
 */

interface Env {
  /** Absolute URL of the app's hourly sequence endpoint. */
  CRON_TARGET_URL: string;
  /** Absolute URL of the app's broadcast drain endpoint. */
  CRON_BROADCAST_URL: string;
  /** Shared API key, set with `wrangler secret put` on both Workers. */
  CRON_SECRET: string;
}

/** Must match the `triggers.crons` entries in wrangler.jsonc exactly. */
const HOURLY = '7 * * * *';
const EVERY_TWO_MINUTES = '*/2 * * * *';

async function post(url: string, secret: string, label: string): Promise<void> {
  if (!url || !secret) {
    console.error(`cron: ${label} URL or CRON_SECRET is not set, skipping`);
    return;
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${secret}`,
        // JSON on purpose. SvelteKit's pre-routing CSRF check tests the
        // content type first and only guards form encodings, so this passes
        // where a form-encoded post would 403 in production (decisions.md, "No Twilio webhooks").
        'content-type': 'application/json'
      },
      body: '{}'
    });
    // The body is the run summary — counts of what was due, claimed and sent.
    // Logging it is the only visibility into a run that nobody watches.
    const body = (await res.text()).slice(0, 500);
    if (res.ok) console.log(`cron: ${label} ${res.status} ${body}`);
    else console.error(`cron: ${label} ${res.status} ${body}`);
  } catch (e) {
    console.error(`cron: ${label} request failed: ${e instanceof Error ? e.message : e}`);
  }
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // Explicit cases with a default that does nothing. A fallthrough here would
    // run the hourly sequence every two minutes, which is far worse than a
    // schedule that silently does nothing and shows up in the logs.
    switch (controller.cron) {
      case HOURLY:
        // waitUntil keeps the invocation alive for the whole request; the
        // sequence paces its sends and a full batch takes appreciably longer
        // than a moment.
        ctx.waitUntil(post(env.CRON_TARGET_URL, env.CRON_SECRET, 'sequence'));
        break;
      case EVERY_TWO_MINUTES:
        ctx.waitUntil(post(env.CRON_BROADCAST_URL, env.CRON_SECRET, 'broadcasts'));
        break;
      default:
        console.error(`cron: no job registered for schedule "${controller.cron}", doing nothing`);
    }
  }
};
