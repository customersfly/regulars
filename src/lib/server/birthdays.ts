import { and, asc, count, eq, isNull, notExists, or, sql } from 'drizzle-orm';
import { claimDailyRun } from './broadcasts';
import { fanOutRun, recipientColumns } from './fan-out';
import { db } from './db';
import { campaign, campaignRun, customer, message, offerTemplate, restaurant } from './db/schema';
import { birthdayEmail } from './email/templates/birthday';
import { logoUrl } from './logos';
import { emailEligible, reachableOn, sendsEmail, sendsSms, smsEligible } from './sending';
import { birthdaySms } from './sms/templates/birthday';
import { isSmsConfigured } from './sms/twilio';
import { todayInZone } from './time';

/**
 * The birthday automation. Evaluated per restaurant in that restaurant's own
 * zone, unlike the sequence's UTC windows: a birthday hangs off a date in a
 * place, with no prior offer to key on. Runs hourly so one job serves every
 * timezone.
 */

/** Local hour at which a restaurant's birthdays go out. Not midnight: a greeting at 00:05 reads as a machine. */
export const BIRTHDAY_SEND_HOUR = 9;

/** Minimum spacing between send starts: 8/s, under Resend's 10 rps. */
const GAP_MS = 125;

/**
 * Guests mailed per tick, across every restaurant. The subrequest sum is in
 * `api/cron/birthdays/+server.ts`; raise this without redoing it there and
 * the ceiling stops meaning anything. A run that truncates resumes next tick.
 */
export const BIRTHDAY_BATCH = 200;

/** Wall-clock stop, with headroom under the cron Worker's fetch limit. A run resumes, so stopping early is cheap. */
export const BIRTHDAY_DEADLINE_MS = 60_000;

export interface BirthdaySummary {
  /** Restaurants whose local clock made them due this tick. */
  due: number;
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /**
   * A restaurant's birthday texts were refused on the day's SMS spend. A
   * date-keyed run cannot ride that out: if the budget stays dry until local
   * midnight the texts are gone until next year. This flag is the only place
   * that loss is visible.
   */
  smsBudgetExhausted: boolean;
  errors: number;
  /** True when the budget or a rate limit ended the tick with work left. */
  stopped: boolean;
}

/**
 * Every restaurant with a live birthday automation, and the offer it sends.
 * `DISTINCT ON` because an automation owns a set of offers and the birthday
 * sends one by policy, not by index: the first active offer.
 */
async function activeBirthdayCampaigns() {
  return (
    db
      .selectDistinctOn([campaign.id], {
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
      .innerJoin(
        offerTemplate,
        and(eq(offerTemplate.campaignId, campaign.id), isNull(offerTemplate.retiredAt))
      )
      .where(
        and(
          eq(campaign.type, 'birthday'),
          // The owner's switch: a campaign is created active.
          eq(campaign.status, 'active'),
          eq(restaurant.isDemo, false),
          isNull(restaurant.pausedAt)
        )
      )
      // `DISTINCT ON` keeps the first row per campaign, so this order decides
      // which offer: the set's own, as the owner's page reads it.
      .orderBy(campaign.id, asc(offerTemplate.position), asc(offerTemplate.createdAt))
  );
}

/**
 * Who is in scope today. Shared by the count, the batch and the completeness
 * check. Offers a guest already holds play no part: a birthday offer carries
 * today's run and a welcome offer none, so `offer_customer_active_uq` lets
 * them coexist.
 */
function birthdayWhere(restaurantId: string, month: number, day: number, channels: string) {
  return and(
    eq(customer.restaurantId, restaurantId),
    eq(customer.birthdayMonth, month),
    eq(customer.birthdayDay, day),
    // Reachable on at least one channel the campaign sends on; an unconditional
    // email check would drop a guest who opted out of email but into texts.
    reachableOn(channels)
  );
}

/** The audience size, for the run's denominator. */
async function countBirthdayGuests(
  restaurantId: string,
  month: number,
  day: number,
  channels: string
) {
  const [row] = await db
    .select({ n: count() })
    .from(customer)
    .where(birthdayWhere(restaurantId, month, day, channels));
  return Number(row?.n ?? 0);
}

/** Which birthday send a guest is being considered for. */
interface BirthdayScope {
  campaignId: string;
  restaurantId: string;
  /** Local date as `YYYY-MM-DD`; its first four characters are the year. */
  date: string;
  month: number;
  day: number;
  /** What this campaign sends on, which decides both halves of "due". */
  channels: string;
}

/**
 * The guests this campaign has not reached this year, oldest signup first.
 * Anti-joined on the year, not today's run: keyed on the run, a guest whose
 * birthday is re-dated would be mailed again the next day. Keyed on the
 * message, not the offer, because the message is the record of having
 * reached someone. `run_key` is an ISO date, so its first four characters
 * are the year.
 */
async function dueBirthdayGuests(scope: BirthdayScope, limit: number) {
  /** Nothing on this channel from this campaign this year. */
  const notReachedOn = (channel: 'email' | 'sms') =>
    notExists(
      db
        .select({ one: sql`1` })
        .from(message)
        .innerJoin(campaignRun, eq(campaignRun.id, message.runId))
        .where(
          and(
            eq(message.customerId, customer.id),
            eq(message.channel, channel),
            eq(campaignRun.campaignId, scope.campaignId),
            sql`left(${campaignRun.runKey}, 4) = ${scope.date.slice(0, 4)}`
          )
        )
    );

  // Per channel, not per guest: a guest whose email went out but whose text
  // did not is still due.
  const arms = [
    sendsEmail(scope.channels) ? and(emailEligible(), notReachedOn('email')) : undefined,
    sendsSms(scope.channels) ? and(smsEligible(), notReachedOn('sms')) : undefined
  ].filter(Boolean);

  return db
    .select(recipientColumns)
    .from(customer)
    .where(
      and(
        birthdayWhere(scope.restaurantId, scope.month, scope.day, scope.channels),
        arms.length > 1 ? or(...arms) : arms[0]
      )
    )
    .orderBy(asc(customer.createdAt))
    .limit(limit);
}

/**
 * One tick. Never throws: the heartbeat runs after it, and a birthday failure
 * must not cost this job its proof that it is alive. The sending is
 * `fanOutRun`'s; only run selection lives here. `opts` exists for the tests.
 */
export async function runBirthdays(
  origin: string,
  now = new Date(),
  opts: { batchUnits?: number; deadlineMs?: number } = {}
): Promise<BirthdaySummary> {
  const summary: BirthdaySummary = {
    due: 0,
    sent: 0,
    failed: 0,
    sentSms: 0,
    failedSms: 0,
    smsBudgetExhausted: false,
    errors: 0,
    stopped: false
  };
  const deadline = Date.now() + (opts.deadlineMs ?? BIRTHDAY_DEADLINE_MS);
  let budget = opts.batchUnits ?? BIRTHDAY_BATCH;

  let live: Awaited<ReturnType<typeof activeBirthdayCampaigns>>;
  try {
    live = await activeBirthdayCampaigns();
  } catch (e) {
    console.error(`birthdays: could not list campaigns: ${e instanceof Error ? e.message : e}`);
    summary.errors++;
    return summary;
  }

  for (const work of live) {
    if (summary.stopped) break;
    try {
      const today = todayInZone(now, work.restaurant.timezone);
      if (today.hour < BIRTHDAY_SEND_HOUR) continue;

      // Decided once for the SMS builder, the affordable limit and the charge:
      // keyed on channels alone, an unconfigured environment would bill a
      // 'both' campaign double. Any texting recipient costs 2 (two budget
      // upserts on top of claim, send, settle).
      const texts = sendsSms(work.channels) && isSmsConfigured();
      const perRecipient = texts ? 2 : 1;

      // Stop before claiming a run this tick would only leave open.
      if (budget < perRecipient || Date.now() >= deadline) {
        summary.stopped = true;
        break;
      }

      // Claimed even when nobody has a birthday today: the run row records
      // that this restaurant's day has been dealt with.
      const runId = await claimDailyRun(work.campaignId, today.date, () =>
        countBirthdayGuests(work.restaurant.id, today.month, today.day, work.channels)
      );
      // Null means done, not merely taken; an unfinished run comes back to continue.
      if (!runId) continue;
      summary.due++;

      const scope: BirthdayScope = {
        campaignId: work.campaignId,
        restaurantId: work.restaurant.id,
        date: today.date,
        month: today.month,
        day: today.day,
        channels: work.channels
      };

      const result = await fanOutRun(
        {
          runId,
          campaignId: work.campaignId,
          restaurantId: work.restaurant.id,
          label: 'birthdays',
          due: (limit) => dueBirthdayGuests(scope, limit),
          // A value, not a callback, so `email` receives a real `IssuedOffer`.
          offer: {
            templateId: work.templateId,
            description: work.description,
            promoCode: work.promoCode,
            orderingUrl: work.orderingUrl
          },
          email: !sendsEmail(work.channels)
            ? undefined
            : (guest, issued) =>
                birthdayEmail({
                  restaurantName: work.restaurant.name,
                  name: guest.name,
                  offerDescription: work.description,
                  promoCode: issued.promoCode,
                  offerUrl: `${origin}/go/${issued.token}`,
                  redemption: work.restaurant.redemption,
                  unsubscribeUrl: `${origin}/unsubscribe?token=${guest.unsubscribeToken}`,
                  contactEmail: work.restaurant.contactEmail ?? undefined,
                  postalAddress: work.restaurant.address ?? undefined,
                  logoUrl: logoUrl(origin, work.restaurant),
                  accent: work.restaurant.accent
                }),
          sms: !texts
            ? undefined
            : (guest, issued) =>
                birthdaySms({
                  restaurantName: work.restaurant.name,
                  name: guest.name,
                  offerDescription: work.description,
                  promoCode: issued.promoCode,
                  offerUrl: `${origin}/go/${issued.token}`
                })
          // No `stillRunning`: switching the automation off takes effect from
          // the next tick.
        },
        // The limit is recipients and the budget is units; convert before the
        // engine runs, since it is charged only afterward.
        { limit: Math.floor(budget / perRecipient), deadline, gapMs: GAP_MS }
      );

      summary.sent += result.sent;
      summary.failed += result.failed;
      summary.sentSms += result.sentSms;
      summary.failedSms += result.failedSms;
      summary.errors += result.errors;
      if (result.smsBudgetExhausted) {
        summary.smsBudgetExhausted = true;
        console.warn(
          `birthdays: SMS budget exhausted for ${work.restaurant.id}; texts lost at local midnight`
        );
      }
      // Charged for work, not outcomes: a restaurant whose sends all threw
      // must not leave the next one the whole ceiling.
      budget -= result.attempted * perRecipient;

      // Stops only for reasons that apply to the whole tick (rate limit,
      // deadline), not for an unfinished run, which would starve the rest.
      if (result.stopped || budget <= 0) summary.stopped = true;
    } catch (e) {
      summary.errors++;
      console.error(
        `birthdays: restaurant ${work.restaurant.id} failed: ${e instanceof Error ? e.message : e}`
      );
    }
  }

  return summary;
}
