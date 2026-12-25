import { JOBS_SECRET, ORIGIN } from '$app/env/private';
import { env } from 'cloudflare:workers';

/**
 * The `SENDS` queue, the one module that reads its binding. A campaign run's batches travel on
 * it: the app sends `{ runId }`, the jobs Worker (`workers/jobs`) consumes it and posts the body
 * to `/api/jobs/send-batch`. Unusable, callers run the same batches inline instead.
 */

export interface SendBatchMessage {
  runId: string;
}

/** The part of a Cloudflare `Queue` binding this app uses. */
export interface SendsQueue {
  send(body: SendBatchMessage, options?: { delaySeconds?: number }): Promise<unknown>;
}

// `npm run dev` emulates a bound queue with nothing consuming it, so dev always sends inline.
const sends = (): SendsQueue | undefined =>
  import.meta.env.MODE === 'development' ? undefined : env.SENDS;

/**
 * Whether run batches go through the queue on this deployment: the binding, and what
 * `/api/jobs/send-batch` needs to take a batch (`JOBS_SECRET`) and link it (`ORIGIN`). Without
 * either, every queued batch would be refused and dropped after its retries.
 */
export function queueBound(): boolean {
  return sends() !== undefined && Boolean(JOBS_SECRET) && Boolean(ORIGIN);
}

/** Queues one batch of `runId`. False when the queue cannot be used, so the caller sends inline. */
export async function enqueueBatch(runId: string, delaySeconds = 0): Promise<boolean> {
  const queue = sends();
  if (!queue || !queueBound()) return false;
  await queue.send({ runId }, { delaySeconds });
  return true;
}
