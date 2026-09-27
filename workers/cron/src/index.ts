/**
 * customersfly-cron: the schedules, and nothing else. adapter-cloudflare
 * regenerates the app's Worker entry on every build and cannot add a
 * `scheduled` export. See docs/decisions.md, "The schedule is a separate Worker".
 * Deliberately has no database, no bindings and no imports from the app.
 */

interface Env {
  /** The app's origin, e.g. `https://customersfly.com`; each job is a path under it. */
  CRON_APP_URL: string;
  /** Shared API key, set with `wrangler secret put` on both Workers. */
  CRON_SECRET: string;
}

/** Must match the `triggers.crons` entries in wrangler.jsonc exactly. */
const SEQUENCE_HOURLY = '7 * * * *';
const BIRTHDAYS_HOURLY = '37 * * * *';
const EVERY_MINUTE = '* * * * *';

async function post(env: Env, path: string, label: string): Promise<void> {
  if (!env.CRON_APP_URL || !env.CRON_SECRET) {
    console.error(`cron: CRON_APP_URL or CRON_SECRET is not set, skipping ${label}`);
    return;
  }
  try {
    const res = await fetch(new URL(path, env.CRON_APP_URL), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.CRON_SECRET}`,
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
        ctx.waitUntil(post(env, '/api/cron/messages', 'sequence'));
        break;
      case BIRTHDAYS_HOURLY:
        ctx.waitUntil(post(env, '/api/cron/birthdays', 'birthdays'));
        break;
      case EVERY_MINUTE:
        ctx.waitUntil(post(env, '/api/cron/broadcasts', 'broadcasts'));
        break;
      default:
        console.error(`cron: no job registered for schedule "${controller.cron}", doing nothing`);
    }
  }
};
