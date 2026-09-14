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
 * The birthday automation (functional spec §4).
 *
 * Its own module rather than a branch of `runSequence`, because the two are
 * anchored differently. The sequence's windows are UTC on purpose — its own
 * comment explains that converting them to each restaurant's zone "would bunch
 * every restaurant's sends into one local moment" — and every row it selects
 * hangs off an existing offer. A birthday hangs off a date in a place, with no
 * prior offer to key on, so it needs the opposite treatment: evaluated per
 * restaurant, in that restaurant's own zone.
 *
 * Runs on the hourly tick. Hourly rather than daily is what makes one job serve
 * every timezone: each restaurant becomes due when *its* local clock passes the
 * send hour, and the tick that notices is whichever one happens to be next.
 */

/**
 * Local hour at which a restaurant's birthdays go out.
 *
 * Not midnight, which is when the local date actually turns over: a birthday
 * greeting delivered at 00:05 reads as an automated system that does not know
 * what time it is, which is precisely the impression this feature exists to
 * avoid. Nine is late enough to be civil and early enough to reach someone
 * before they make dinner plans.
 */
export const BIRTHDAY_SEND_HOUR = 9;

/**
 * Minimum spacing between send starts — a ceiling of 8/s, under Resend's
 * documented 10 requests/second per team. The same figure the broadcast drain
 * paces at, and for the same reason; anything larger buys no safety and costs
 * wall clock this job does not have to spend.
 */
const GAP_MS = 125;

/**
 * Guests mailed per tick, across every restaurant.
 *
 * Four subrequests each — offer, claim, send, settle. This job owns its own
 * invocation now, so the sum is in `api/cron/birthdays/+server.ts` rather than
 * shared with the sequence's; raise this without redoing it there and the
 * ceiling stops meaning anything.
 *
 * Raised from 60 with the move, and worth being plain that this is the least
 * load-bearing number here: birthdays arrive at roughly `list size / 365` a
 * day, so even a 20,000-guest restaurant produces ~55 in a day and 60 was
 * already enough for one. It is 200 because a whole invocation makes it free,
 * not because anything was short — and a run that truncates resumes on the next
 * hourly tick inside the same local day regardless.
 */
export const BIRTHDAY_BATCH = 200;

/**
 * Wall-clock stop. It owns its request now, so this is bounded only by the
 * ~90-100s the cron Worker's fetch allows — 60s leaves 30-40s of headroom that
 * costs nothing to keep.
 *
 * Stopping early is cheap because a run resumes: the remaining guests go out on
 * the next tick, an hour later on the same local day, rather than being cut off
 * mid-send with claims left dangling. That is also why the headroom is worth
 * more than the throughput would be.
 */
export const BIRTHDAY_DEADLINE_MS = 60_000;

export interface BirthdaySummary {
  /** Restaurants whose local clock made them due this tick. */
  due: number;
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /**
   * A restaurant's birthday texts were refused on the day's SMS spend.
   *
   * Worth its own field because a birthday run cannot ride out the refusal
   * the way a broadcast can: the run is keyed to today, and if the budget
   * stays dry until local midnight the next day's `claimDailyRun` closes it
   * with the texts unsent — gone until next year, since the year anti-join
   * (correctly) refuses to re-run a past date. This flag is the only place
   * that loss is visible; see decisions.md §17, "The one loss a date-keyed
   * run cannot ride out".
   */
  smsBudgetExhausted: boolean;
  errors: number;
  /** True when the budget or a rate limit ended the tick with work left. */
  stopped: boolean;
}

/**
 * Every restaurant with a live birthday automation, and the text it sends.
 *
 * `DISTINCT ON` because an automation owns a *set* of offers now
 * (`offer_template.campaign_id`) and the birthday's is one by policy rather
 * than by any index: a plain join would emit one work row per template, and the
 * second would try to resume the same day's run carrying different text. The
 * present is the first active offer, which is the one the owner's page edits.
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
          // A campaign is created sending (decisions.md §45), so a draft here
          // means the owner has switched it off — or that the admin edit page
          // filled in a missing row for a restaurant that predates the feature.
          // Either way this is the whole of that switch.
          eq(campaign.status, 'active'),
          // The same two exclusions the reminder sequence makes: a demo
          // restaurant's guests are real people from the marketing site, and a
          // paused restaurant has been deliberately silenced.
          eq(restaurant.isDemo, false),
          isNull(restaurant.pausedAt)
        )
      )
      // `DISTINCT ON` keeps the first row per campaign, so this is what decides
      // which offer that is: the set's own order, the same one the owner's page
      // and the welcome issuer read.
      .orderBy(campaign.id, asc(offerTemplate.position), asc(offerTemplate.createdAt))
  );
}

/**
 * Who is in scope today: this restaurant's guests whose birthday is today and
 * who may be emailed. Shared by the count, the batch and the completeness
 * check, so all three agree on who the day is about.
 *
 * Offers a guest already holds play no part here — the same rule as the
 * broadcast audience. An offer is a tracked ordering link that never lapses,
 * so a guest who signed up last week still gets their birthday offer beside
 * their welcome one.
 *
 * Nothing in the schema objects: `offer_customer_active_uq` keys on
 * `coalesce(run_id, campaign_id)`, and a birthday offer carries today's run
 * while a welcome offer carries none, so the two coexist by construction.
 */
function birthdayWhere(restaurantId: string, month: number, day: number, channels: string) {
  return and(
    eq(customer.restaurantId, restaurantId),
    eq(customer.birthdayMonth, month),
    eq(customer.birthdayDay, day),
    // Reachable on at least one channel this campaign sends on. Email is
    // opt-out and SMS is opt-in, so on 'both' a guest who unsubscribed from
    // email but consented to texts is still owed their birthday offer — and an
    // unconditional email check would have silently dropped them. The
    // predicate itself lives in sending.ts, shared with the broadcast
    // audience, so the two jobs cannot drift on who is reachable.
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
 * The guests this campaign has **not** reached this year, oldest signup first.
 *
 * Anti-joined on the **year**, not on today's run, and the difference is a real
 * hole rather than a nicety. Keyed on the run, a guest whose birthday moved from
 * the 30th to the 31st would be mailed again the next day — verified, two emails
 * and two live offers — and again for as many days as it kept moving.
 *
 * The public signup form is no longer how that happens: a birthday is fill-once
 * there, so a stranger who knows an address cannot re-date it (decisions.md
 * §19). What remains is an admin editing the field, and the Phase 2 preference
 * centre handing it back to the guest — fewer hands, but the same arithmetic,
 * and the spec promises one birthday offer a year either way.
 *
 * It still does everything the per-run check did, because today's run is in
 * this year: a resumed run advances instead of starting over, so a long day
 * cannot walk into Cloudflare's subrequest cap, and a guest already reached is
 * never re-selected — their offer stays put, since `offer_customer_active_uq`
 * is a full unique index and `ensureOffer` adopts rather than re-mints.
 *
 * Keyed on the message rather than the offer, because the message is the record
 * of having reached someone; the offer is only what they were reached with.
 * `run_key` is an ISO date, so its first four characters sort and compare as
 * the year without a date function in the predicate.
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

  // Per channel, not per guest. A campaign that texts as well as mails owes two
  // messages, and a guest whose email went out but whose text did not is still
  // due — while one who has had both is not, which is what keeps the promise of
  // one birthday offer a year on each channel.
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
 * One tick. Never throws, though it owns its endpoint now rather than riding
 * the sequence's: the heartbeat and the ring check run after it, and a birthday
 * failure must not cost this job its own proof that it is alive.
 *
 * The sending itself is `fanOutRun`'s, shared with the broadcast drain. What
 * belongs here is only what is genuinely different: which restaurants are due,
 * in their own timezone, and which run represents today.
 *
 * `opts` exists for the tests, which need a run that stops somewhere provable —
 * and, since `BIRTHDAY_BATCH` is now 200, one that does not seed two hundred
 * guests to find the ceiling. Production passes neither. Mirrors `runSequence`.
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

      // Decided once, because three things key on it: whether the engine gets
      // an SMS builder at all, how many recipients this tick can afford, and
      // how much each one costs afterward. Keying any of them on the
      // campaign's channels alone would bill a 'both' campaign double in an
      // unconfigured environment where no text can go out — halving birthday
      // throughput to pay for work that never happens.
      //
      // Any texting recipient costs 2 units, text-only included: a text alone
      // is ~6 subrequests (offer, two budget upserts, claim, send, settle)
      // against email's ~4, and charging it as 1 would let a channels='sms'
      // campaign — reachable by seed or admin SQL even though no UI writes it
      // — run 60 recipients at ~360 subrequests against the ~280 the cron
      // endpoint budgets for this job. The same conservatism as the drain's
      // text-only batch tier.
      const texts = sendsSms(work.channels) && isSmsConfigured();
      const perRecipient = texts ? 2 : 1;

      // Not enough budget for even one of this campaign's recipients, so stop
      // before claiming a run this tick would only leave open.
      if (budget < perRecipient || Date.now() >= deadline) {
        summary.stopped = true;
        break;
      }

      // Claimed even when nobody has a birthday today, and deliberately so: the
      // run row is what records that this restaurant's day has been dealt with,
      // so a later tick the same day does no work rather than re-running the
      // query every hour until midnight.
      const runId = await claimDailyRun(work.campaignId, today.date, () =>
        countBirthdayGuests(work.restaurant.id, today.month, today.day, work.channels)
      );
      // This restaurant's day is already finished. Null means *done*, not
      // merely taken — an unfinished run comes back so this tick continues it.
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
          // Always an offer: the offer is the birthday present. A value, not a
          // callback, so `email` below receives a real `IssuedOffer` rather
          // than one it has to null-check and could never see null.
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
                  logoUrl: logoUrl(origin, work.restaurant)
                }),
          // The owner's switch. A birthday text is a second, unprompted
          // message on a channel the guest has heard from once, so the
          // campaign starts on email alone.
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
          // No `stillRunning`: a birthday batch is a handful of guests, and
          // there is nothing to revoke mid-flight — turning the automation off
          // takes effect from the next tick, and pausing the restaurant is
          // caught by `activeBirthdayCampaigns` at the top of it.
        },
        // The limit is *recipients* and the budget is *units*, so the
        // conversion has to happen here, before the engine runs — a
        // both-channel campaign handed `limit: budget` would work the full
        // sixty recipients at two units each and only be charged afterward,
        // when the subrequests are already spent and the ceiling the charge
        // exists to enforce is already blown.
        { limit: Math.floor(budget / perRecipient), deadline, gapMs: GAP_MS }
      );

      summary.sent += result.sent;
      summary.failed += result.failed;
      summary.sentSms += result.sentSms;
      summary.failedSms += result.failedSms;
      summary.errors += result.errors;
      if (result.smsBudgetExhausted) {
        summary.smsBudgetExhausted = true;
        // Named per restaurant as well as flagged, because the stake is a
        // date: if the budget stays dry until this restaurant's midnight, the
        // sweep in `claimDailyRun` closes today's run tomorrow with the texts
        // unsent, and the year anti-join means they are gone until next year.
        console.warn(
          `birthdays: SMS budget exhausted for ${work.restaurant.id}; texts lost at local midnight`
        );
      }
      // Charged for work, not for outcomes. Budgeting by `sent + failed` let a
      // restaurant whose sends all threw cost a full batch and pay nothing, so
      // the next restaurant started again with the whole ceiling — three of
      // them ran 180 recipients against a limit of 60, and the tick reported
      // itself complete.
      //
      // A recipient on both channels is charged double, because that is what
      // they cost: each channel spends its own claim, send and settle, and the
      // text adds two rate-limit upserts on top. The budget is a subrequest
      // ceiling shared with the reminder sequence and the review refresh
      // (`api/cron/messages/+server.ts`), so charging a texting restaurant the
      // same as a mailing one would quietly overspend it by half. The same
      // cost already shrank the limit above; this charge is what carries the
      // spend to the next restaurant's share.
      budget -= result.attempted * perRecipient;

      // The engine stopped for a reason that applies to the whole tick, not
      // just this restaurant: a provider rate limit, or the deadline.
      // Deliberately not tied to the run being *unfinished* — one restaurant
      // whose guest keeps erroring would then starve every restaurant after it
      // of a tick it had the budget to serve.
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
