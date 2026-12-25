// The app's schedule and queue consumer; README.md says why they are a separate Worker.

interface Env {
  /** The app Worker (`regulars`), bound in cloudflare.config.ts. */
  APP: { fetch(request: Request): Promise<Response> };
  /** A secret on this Worker; must match the app's. */
  JOBS_SECRET?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface QueueMessage {
  readonly body: unknown;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

interface MessageBatch {
  readonly messages: readonly QueueMessage[];
}

/** A failed batch waits this long before the queue offers it again. */
const RETRY_DELAY_SECONDS = 60;

// The host is a placeholder: a service binding routes by binding, and the app takes the
// public origin for its links from its own ORIGIN.
function post(env: Env, path: string, body: unknown): Promise<Response> {
  return env.APP.fetch(
    new Request(`https://regulars.internal${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.JOBS_SECRET ?? ''}`,
        // JSON, not a form: SvelteKit's CSRF check refuses a cross-site form post.
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    }),
  );
}

async function hourly(env: Env): Promise<void> {
  try {
    const response = await post(env, '/api/jobs/hourly', {});
    // The app's answer is each job's outcome; logging it is the Worker's only view of the run.
    const summary = (await response.text()).slice(0, 2000);
    if (response.ok) console.log(`jobs: hourly ${response.status} ${summary}`);
    else console.error(`jobs: hourly ${response.status} ${summary}`);
  } catch (e) {
    console.error(`jobs: hourly request failed: ${e instanceof Error ? e.message : e}`);
  }
}

export default {
  async scheduled(_controller: unknown, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(hourly(env));
  },

  // One message is one batch of a campaign run; the app queues the next itself.
  async queue(batch: MessageBatch, env: Env) {
    for (const message of batch.messages) {
      try {
        const response = await post(env, '/api/jobs/send-batch', message.body);
        if (response.ok) {
          message.ack();
        } else {
          console.error(`jobs: send-batch ${response.status} ${await response.text()}`);
          message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
        }
      } catch (e) {
        console.error(`jobs: send-batch request failed: ${e instanceof Error ? e.message : e}`);
        message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
      }
    }
  },
};
