import { runBirthdays } from '$lib/server/birthdays';
import { runCronJob } from '$lib/server/cron';
import type { RequestHandler } from './$types';

/**
 * The birthday automation, driven from outside once an hour: each restaurant
 * becomes due when its local clock passes `BIRTHDAY_SEND_HOUR`, so hourly is
 * what lets one schedule serve every timezone. A run truncated by its deadline
 * resumes next tick inside the same local day (`claimDailyRun` records the day).
 */
export const POST: RequestHandler = (event) =>
  runCronJob('birthdays', event, async (origin) => ({ birthdays: await runBirthdays(origin) }));
