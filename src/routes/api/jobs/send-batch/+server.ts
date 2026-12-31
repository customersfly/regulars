import { error, json } from '@sveltejs/kit';
import * as v from 'valibot';
import { authorizeJobRequest, jobOrigin, runJob } from '#lib/server/jobs.js';
import { stepRun } from '#lib/server/runs.js';
import type { RequestHandler } from './$types';

const Message = v.object({ runId: v.pipe(v.string(), v.minLength(1)) });

/**
 * One queued batch of a campaign run, posted by the jobs Worker's queue consumer. A failure
 * answers 500, so the consumer retries the message; a batch sent twice sends nothing twice.
 */
export const POST: RequestHandler = async ({ request }) => {
  await authorizeJobRequest(request);
  const parsed = v.safeParse(Message, await request.json().catch(() => null));
  if (!parsed.success) error(400, 'Expected { runId }');
  const { runId } = parsed.output;
  const origin = await jobOrigin(['send-batch']);
  const outcome = await runJob('send-batch', async () => {
    const { status, ...counts } = await stepRun(runId, origin);
    // An hourly job's `stopped` means out of time or sends; here it means the run may not send.
    return { ...counts, [status === 'stopped' ? 'paused' : status]: 1 };
  });
  return json(outcome, { status: outcome.ok ? 200 : 500 });
};
