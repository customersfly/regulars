import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { runBirthdays } from '$lib/server/birthdays';
import { isEmailConfigured } from '$lib/server/email/resend';
import { WATCHES, checkJobHealth, recordJobSuccess } from '$lib/server/job-health';
import { bearerToken, secretMatches } from '$lib/server/secrets';
import type { RequestHandler } from './$types';

/**
 * The birthday automation, driven from outside once an hour: each restaurant
 * becomes due when its local clock passes `BIRTHDAY_SEND_HOUR`, so hourly is
 * what lets one schedule serve every timezone. A run truncated by its deadline
 * resumes next tick inside the same local day (`claimDailyRun` records the day).
 */
export const POST: RequestHandler = async ({ request, url }) => {
  if (!env.CRON_SECRET) {
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), env.CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Before anything is claimed: claiming without a provider would mark every
  // due guest failed, and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  const started = Date.now();
  const birthdays = await runBirthdays(url.origin);

  // The heartbeat, recorded only after the work and past the guards, so a
  // deployment that cannot send never looks alive.
  await Promise.all([
    recordJobSuccess('birthdays', url.origin),
    checkJobHealth(WATCHES.birthdays, url.origin)
  ]);

  const summary = { ok: true as const, ms: Date.now() - started, birthdays };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return json(summary);
};
