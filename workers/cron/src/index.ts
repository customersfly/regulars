/**
 * customersfly-cron: the schedules, and nothing else. adapter-cloudflare
 * regenerates the app's Worker entry on every build and cannot add a
 * `scheduled` export. See docs/decisions.md, "The schedule is a separate Worker".
 * Deliberately has no database, no bindings and no imports from the app.
 */

interface Env {
  /** Absolute URL of the app's hourly sequence endpoint. */
  CRON_TARGET_URL: string;
  /** Absolute URL of the app's broadcast drain endpoint. */
  CRON_BROADCAST_URL: string;
  /** Absolute URL of the app's birthday endpoint. */
  CRON_BIRTHDAYS_URL: string;
  /** Shared API key, set with `wrangler secret put` on both Workers. */
  CRON_SECRET: string;
}

/** Must match the `triggers.crons` entries in wrangler.jsonc exactly. */
const SEQUENCE_HOURLY = '7 * * * *';
const BIRTHDAYS_HOURLY = '37 * * * *';
const EVERY_MINUTE = '* * * * *';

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
        // JSON on purpose: SvelteKit's CSRF check 403s a form-encoded post.
        'content-type': 'application/json'
      },
      body: '{}'
    });
    // The run summary; logging it is the only visibility into the run.
    const body = (await res.text()).slice(0, 500);
    if (res.ok) console.log(`cron: ${label} ${res.status} ${body}`);
    else console.error(`cron: ${label} ${res.status} ${body}`);
  } catch (e) {
    console.error(`cron: ${label} request failed: ${e instanceof Error ? e.message : e}`);
  }
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // A default that does nothing: a fallthrough would run the hourly sequence once a minute.
    switch (controller.cron) {
      case SEQUENCE_HOURLY:
        // waitUntil keeps the invocation alive for the whole paced request.
        ctx.waitUntil(post(env.CRON_TARGET_URL, env.CRON_SECRET, 'sequence'));
        break;
      case BIRTHDAYS_HOURLY:
        ctx.waitUntil(post(env.CRON_BIRTHDAYS_URL, env.CRON_SECRET, 'birthdays'));
        break;
      case EVERY_MINUTE:
        ctx.waitUntil(post(env.CRON_BROADCAST_URL, env.CRON_SECRET, 'broadcasts'));
        break;
      default:
        console.error(`cron: no job registered for schedule "${controller.cron}", doing nothing`);
    }
  }
};
