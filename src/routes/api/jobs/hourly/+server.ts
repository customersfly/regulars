import { json } from '@sveltejs/kit';
import { authorizeJobRequest, jobOrigin, runHourly } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types';

// The jobs Worker's hourly cron. Each job's outcome is answered and written to `job_run`.
export const POST: RequestHandler = async ({ request, url }) => {
	await authorizeJobRequest(request);
	return json(await runHourly({ origin: jobOrigin(url) }));
};
