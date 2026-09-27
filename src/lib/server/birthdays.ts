import { and, count, eq, isNull, ne, notExists, sql } from 'drizzle-orm';
import { firstActiveOfferId } from './automations';
import { db } from './db';
import { campaign, campaignRun, customer, message, offerTemplate, restaurant } from './db/schema';
import { addSends, noSends, type Channel, type SendCounts } from './delivery';
import { fanOutRun, sendableOn } from './fan-out';
import { reachableOn } from './sending';
import { todayInZone } from './time';
import { logError } from './log';

/**
 * The birthday automation. Evaluated per restaurant in that restaurant's own
 * zone, unlike the sequence's UTC windows: a birthday hangs off a date in a
 * place, with no prior offer to key on. Runs hourly so one job serves every
 * timezone.
 */

/** Local hour at which a restaurant's birthdays go out. Not midnight: a greeting at 00:05 reads as a machine. */
const BIRTHDAY_SEND_HOUR = 9;

/** Guests one tick may reach across every restaurant. A run cut short resumes next tick. */
const BIRTHDAY_LIMIT = 200;

/** Wall-clock stop, with headroom under the cron Worker's fetch limit. A run resumes, so stopping early is cheap. */
const BIRTHDAY_DEADLINE_MS = 60_000;

export interface BirthdaySummary extends SendCounts {
  /** Restaurants whose local clock made them due this tick. */
  due: number;
  /**
   * A restaurant's birthday texts were refused on the day's SMS spend. A
   * date-keyed run cannot ride that out: if the budget stays dry until local
   * midnight the texts are gone until next year. This flag is the only place
   * that loss is visible.
   */
  smsBudgetExhausted: boolean;
}

/** Every restaurant with a live birthday automation, and the offer it sends. */
async function activeBirthdayCampaigns() {
  return (
    db
      .select({
        restaurant,
        campaignId: campaign.id,
        channels: campaign.channels,
        templateId: offerTemplate.id,
        description: offerTemplate.description,
        promoCode: offerTemplate.promoCode,
        orderingUrl: offerTemplate.orderingUrl
      })
      .from(campaign)
      .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
      // One offer by policy, not by index: the set's first active one, as the
      // owner's page reads it. A literal qualifier, since `firstActiveOfferId`
      // is a raw subquery.
      .innerJoin(offerTemplate, eq(offerTemplate.id, firstActiveOfferId(sql`"campaign"."id"`)))
      .where(
        and(
          eq(campaign.type, 'birthday'),
          // The owner's switch: a campaign is created active.
          eq(campaign.status, 'active'),
          eq(restaurant.isDemo, false),
          isNull(restaurant.pausedAt)
        )
      )
      .orderBy(campaign.id)
  );
}

/**
 * Today's run for a birthday campaign: creates it, or resumes one this day
 * already started and did not finish. Null only when the day is done, so a
 * tick cut off mid-send is resumed rather than abandoned; the per-guest claim
 * is what prevents a duplicate.
 */
async function claimDailyRun(
  campaignId: string,
  runKey: string,
  plannedRecipients: () => Promise<number>
): Promise<string | null> {
  const today = () =>
    db
      .select({ id: campaignRun.id, status: campaignRun.status })
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.runKey, runKey)))
      .limit(1);

  // The common case, looked up first so `plannedRecipients` is never paid for a declined run.
  const [already] = await today();
  if (already) return already.status === 'running' ? already.id : null;

  // A previous day left running would collide on `campaign_run_live_uq`, a different
  // index from the one the insert below infers, and throw rather than defer.
  await db
    .update(campaignRun)
    .set({ status: 'done', finishedAt: new Date() })
    .where(
      and(
        eq(campaignRun.campaignId, campaignId),
        eq(campaignRun.status, 'running'),
        ne(campaignRun.runKey, runKey)
      )
    );

  const [created] = await db
    .insert(campaignRun)
    .values({ campaignId, status: 'running', plannedRecipients: await plannedRecipients(), runKey })
    .onConflictDoNothing({
      target: [campaignRun.campaignId, campaignRun.runKey],
      where: sql`run_key is not null`
    })
    .returning({ id: campaignRun.id });
  if (created) return created.id;

  // Another tick created today between the lookup and the insert.
  const [winner] = await today();
  return winner?.status === 'running' ? winner.id : null;
}

/**
 * One tick. Never throws: the heartbeat runs after it, and a birthday failure
 * must not cost this job its proof that it is alive. `opts` exists for the tests.
 */
export async function runBirthdays(
  origin: string,
  now = new Date(),
  opts: { limit?: number } = {}
): Promise<BirthdaySummary> {
  const summary: BirthdaySummary = { ...noSends(), due: 0, smsBudgetExhausted: false };
  const deadline = Date.now() + BIRTHDAY_DEADLINE_MS;
  let left = opts.limit ?? BIRTHDAY_LIMIT;

  let live: Awaited<ReturnType<typeof activeBirthdayCampaigns>>;
  try {
    live = await activeBirthdayCampaigns();
  } catch (e) {
    logError('birthdays: could not list campaigns', e);
    summary.errors++;
    return summary;
  }

  for (const work of live) {
    try {
      const today = todayInZone(now, work.restaurant.timezone);
      if (today.hour < BIRTHDAY_SEND_HOUR) continue;

      // A text-only campaign on a deployment without Twilio has nothing to
      // send: no run to open, and nothing to report.
      const open = sendableOn(work.channels);
      if (!open.email && !open.sms) continue;

      // Stop before claiming a run this tick would only leave open.
      if (left <= 0 || Date.now() >= deadline) {
        summary.stopped = true;
        break;
      }

      // Who is in scope today, reached or not. Offers a guest already holds
      // play no part: a birthday offer carries today's run and a welcome offer
      // none, so `offer_customer_active_uq` lets them coexist. Reachable on at
      // least one channel the campaign sends on, or an email opt-out would drop
      // a guest who opted into texts.
      const audience = and(
        eq(customer.restaurantId, work.restaurant.id),
        eq(customer.birthdayMonth, today.month),
        eq(customer.birthdayDay, today.day),
        reachableOn(work.channels)
      );

      // Claimed even when nobody has a birthday today: the run row records
      // that this restaurant's day has been dealt with.
      const runId = await claimDailyRun(work.campaignId, today.date, async () => {
        const [row] = await db.select({ n: count() }).from(customer).where(audience);
        return row.n;
      });
      if (!runId) continue;
      summary.due++;

      /**
       * Nothing on this channel from this campaign this year. Keyed on the
       * year, not today's run: a guest whose birthday is re-dated would
       * otherwise be reached again the next day. Keyed on the message, the
       * record of having reached someone. `run_key` is an ISO date.
       */
      const notReached = (channel: Channel) =>
        notExists(
          db
            .select({ one: sql`1` })
            .from(message)
            .innerJoin(campaignRun, eq(campaignRun.id, message.runId))
            .where(
              and(
                eq(message.customerId, customer.id),
                eq(message.channel, channel),
                eq(campaignRun.campaignId, work.campaignId),
                sql`left(${campaignRun.runKey}, 4) = ${today.date.slice(0, 4)}`
              )
            )
        );

      const result = await fanOutRun(
        {
          runId,
          campaignId: work.campaignId,
          restaurant: work.restaurant,
          origin,
          channels: work.channels,
          audience,
          notReached,
          say: {
            offer: {
              templateId: work.templateId,
              description: work.description,
              promoCode: work.promoCode,
              orderingUrl: work.orderingUrl
            },
            message: (issued) => ({
              type: 'birthday',
              offer: issued,
              gift: { description: work.description, promoCode: issued.promoCode }
            })
          },
          // No `stillRunning`: switching the automation off takes effect from the next tick.
          label: 'birthdays'
        },
        { limit: left, deadline }
      );

      addSends(summary, result);
      left -= result.worked;
      if (result.smsBudgetExhausted) {
        summary.smsBudgetExhausted = true;
        console.warn(
          `birthdays: SMS budget exhausted for ${work.restaurant.id}; texts lost at local midnight`
        );
      }
      // Only what applies to the whole tick (its limit, the clock, Resend's
      // limit) stops it; an unfinished run would starve the restaurants behind it.
      if (result.stopped || left <= 0) {
        summary.stopped = true;
        break;
      }
    } catch (e) {
      summary.errors++;
      logError(`birthdays: restaurant ${work.restaurant.id} failed`, e);
    }
  }

  return summary;
}
