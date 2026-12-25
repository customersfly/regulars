import { json } from '@sveltejs/kit';
import { authorizeJobRequest, jobOrigin, runHourly } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types';

// The jobs Worker's hourly cron. Each job's outcome is answered and written to `job_run`.
export const POST: RequestHandler = async ({ request }) => {
  await authorizeJobRequest(request);
  const origin = await jobOrigin(['scheduled-campaigns', 'birthdays', 'follow-ups']);
  return json(await runHourly({ origin }));
};
