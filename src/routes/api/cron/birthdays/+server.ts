import { runBirthdays } from '#lib/server/birthdays.js';
import { runCronJob } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types';

/**
 * The birthday automation, driven from outside once an hour: each restaurant
 * becomes due when its local clock passes `BIRTHDAY_SEND_HOUR`, so hourly is
 * what lets one schedule serve every timezone. A run truncated by its deadline
 * resumes next tick inside the same local day (the day's run records it).
 */
export const POST: RequestHandler = (event) =>
  runCronJob('birthdays', event, async (origin) => ({ birthdays: await runBirthdays(origin) }));
