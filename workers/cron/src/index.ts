/**
 * customersfly-cron — the schedule, and nothing else.
 *
 * The app itself cannot carry a cron trigger: adapter-cloudflare regenerates
 * its worker entry on every build and offers no way to add a `scheduled`
 * export, so the schedule has to live somewhere the adapter doesn't touch.
 * See docs/decisions.md, "The schedule is a separate Worker".
 *
 * Deliberately has no database, no bindings and no imports from the app. All
 * the work happens behind the endpoint; this only decides when.
 */

interface Env {
  /** Absolute URL of the app's cron endpoint. */
  CRON_TARGET_URL: string;
  /** Shared API key, set with `wrangler secret put` on both Workers. */
  CRON_SECRET: string;
}

async function trigger(env: Env): Promise<void> {
  if (!env.CRON_TARGET_URL || !env.CRON_SECRET) {
    console.error('cron: CRON_TARGET_URL or CRON_SECRET is not set, skipping');
    return;
  }
  try {
    const res = await fetch(env.CRON_TARGET_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.CRON_SECRET}`,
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
    if (res.ok) console.log(`cron: ${res.status} ${body}`);
    else console.error(`cron: ${res.status} ${body}`);
  } catch (e) {
    console.error(`cron: request failed: ${e instanceof Error ? e.message : e}`);
  }
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // waitUntil keeps the invocation alive for the whole request; the sequence
    // paces its sends and a full batch takes appreciably longer than a moment.
    ctx.waitUntil(trigger(env));
  }
};
