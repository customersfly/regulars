import { form, getRequestEvent, query } from '$app/server';
import { requireAdmin } from '#lib/server/guards.js';
import { jobsPanel, runHourly } from '#lib/server/jobs.js';

/** Every job's last run, and whether the schedule can reach this deployment. */
export const getJobs = query(async () => {
  requireAdmin();
  return jobsPanel();
});

/** The hourly run, inline and now: what the cron would do, and how follow-ups run in dev. */
export const runHourlyNow = form(async () => {
  requireAdmin();
  const outcomes = await runHourly({ origin: getRequestEvent().url.origin });
  return { failed: Object.values(outcomes).filter((o) => !o.ok).length };
});
