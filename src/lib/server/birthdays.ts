import { and, eq, sql } from 'drizzle-orm';
import { sendsEmail, sendsSms } from '#lib/sms.js';
import { db } from '#lib/server/db/index.js';
import { campaign, customer, restaurant, type Channel } from '#lib/server/db/schema.js';
import { sendBudget, type SendBudget } from '#lib/server/delivery.js';
import { errorCode } from '#lib/server/error-code.js';
import { configuredChannels, restaurantAutomates } from '#lib/server/eligibility.js';
import { campaignGifts } from '#lib/server/offers.js';
import { openDayRun, runAudience, sendBatch, type BatchCounts } from '#lib/server/runs.js';
import { todayInZone } from '#lib/server/time.js';

/**
 * The birthday automation, run by the hourly job. Each restaurant is evaluated on its own clock:
 * from 09:00 local, its guests whose birthday is today get one birthday offer through that day's
 * run (`campaign_run_day_uq`), at most once a year. A day the job missed is not carried over.
 */

/** Not midnight: a greeting at 00:05 reads as a machine. */
export const BIRTHDAY_SEND_HOUR = 9;

/** What a pass did. `due` counts restaurants whose day was worked; `stopped` is 1 when time or calls ran out. */
export async function runBirthdays({
  now,
  origin,
  deadline,
  budget = sendBudget(),
}: {
  now: Date;
  origin: string;
  deadline: number;
  budget?: SendBudget;
}): Promise<Record<string, number>> {
  const counts: Record<string, number> & BatchCounts = {
    due: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    unsent: 0,
    errors: 0,
    stopped: 0,
  };
  const configured = configuredChannels();
  const live = await db()
    .select({ campaign, timezone: restaurant.timezone })
    .from(campaign)
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .where(and(eq(campaign.type, 'birthday'), eq(campaign.status, 'active'), restaurantAutomates()))
    .orderBy(campaign.id);

  for (const { campaign: c, timezone } of live) {
    if (Date.now() >= deadline || budget.left <= 0) {
      counts.stopped = 1;
      break;
    }
    const today = todayInZone(now, timezone);
    if (today.hour < BIRTHDAY_SEND_HOUR) continue;
    // Texts only, on a deployment with no Twilio: no run to open, nothing to report.
    const open =
      (sendsEmail(c.channels) && configured.email) || (sendsSms(c.channels) && configured.sms);
    if (!open || (await campaignGifts(c.id)).length === 0) continue;

    try {
      // Claimed even when nobody has a birthday today: the row says the day was dealt with.
      const run = await openDayRun(c.id, today.date, async () => {
        const { where } = runAudience({ id: '', startedAt: now, localDate: today.date }, c);
        const [row] = await db()
          .select({ n: sql<number>`count(*)::int` })
          .from(customer)
          .where(where);
        return row.n;
      });
      if (!run) continue;
      counts.due += 1;
      let status = 'more';
      const closed = new Set<Channel>();
      while (status === 'more' && Date.now() < deadline && budget.left > 0) {
        const batch = await sendBatch(run.id, { origin, deadline, budget, closed });
        for (const key of ['sent', 'failed', 'skipped', 'unsent', 'errors'] as const) {
          counts[key] += batch[key];
        }
        status = batch.status;
      }
      if (status === 'more') counts.stopped = 1;
    } catch (e) {
      counts.errors += 1;
      console.error(`birthdays: campaign ${c.id} failed: ${errorCode(e)}`);
    }
  }
  return counts;
}
