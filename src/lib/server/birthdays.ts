import { and, eq, isNull, notExists, sql } from 'drizzle-orm';
import { claimDailyRun, finishRun } from './broadcasts';
import { ensureOffer } from './broadcast-drain';
import { db } from './db';
import { campaign, customer, message, offerTemplate, restaurant } from './db/schema';
import { birthdayEmail } from './email/templates/birthday';
import { sendEmail } from './email/resend';
import { claimBroadcastMessage, offerExpiry, releaseClaim, settleMessage } from './offers';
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
 * Four subrequests each — offer, claim, send, settle — so this is the number
 * that keeps the invocation inside Cloudflare's subrequest cap, shared with
 * `runSequence` and the review refresh in the same request.
 */
export const BIRTHDAY_BATCH = 60;

/**
 * Wall-clock stop. Smaller than the drain's 45s because this job does not own
 * its request: the hourly endpoint runs the reminder sequence before it and the
 * review refresh after, all inside Cloudflare's ~100s edge timeout on the cron
 * Worker's fetch.
 *
 * Stopping early is cheap now that a run resumes — the remaining guests go out
 * on the next tick, an hour later on the same day, rather than being cut off
 * mid-send with claims left dangling.
 */
export const BIRTHDAY_DEADLINE_MS = 30_000;

export interface BirthdaySummary {
  /** Restaurants whose local clock made them due this tick. */
  due: number;
  sent: number;
  failed: number;
  errors: number;
  /** True when the budget or a rate limit ended the tick with work left. */
  stopped: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every restaurant with a live birthday automation, and the text it sends. */
async function activeBirthdayCampaigns() {
  return db
    .select({
      restaurant,
      campaignId: campaign.id,
      description: offerTemplate.description,
      expiryDays: offerTemplate.expiryDays
    })
    .from(campaign)
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .innerJoin(offerTemplate, eq(offerTemplate.id, campaign.templateId))
    .where(
      and(
        eq(campaign.type, 'birthday'),
        // A draft is the state every birthday campaign starts in, and it means
        // the owner has not turned it on. This is the whole of that switch.
        eq(campaign.status, 'active'),
        // The same two exclusions the reminder sequence makes: a demo
        // restaurant's guests are real people from the marketing site, and a
        // paused restaurant has been deliberately silenced.
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt)
      )
    );
}

/**
 * This restaurant's guests whose birthday is today, and who may be emailed.
 *
 * Deliberately **does not** skip a guest already holding a live offer, which is
 * where this parts company with an offer-drop broadcast. `audienceWhere`'s
 * anti-join exists because a second promotional code is waste — somebody with
 * an unredeemed offer already has a reason to come in. A birthday is not a
 * promotion: the date is the point, it comes once a year, and skipping it
 * because the guest happens to be holding a welcome offer would mean a guest
 * who signed up last week gets nothing on their birthday.
 *
 * Nothing in the schema objects: `offer_customer_active_uq` keys on
 * `coalesce(run_id, campaign_id)`, and a birthday offer carries today's run
 * while a welcome offer carries none, so the two coexist by construction.
 */
async function birthdayGuests(restaurantId: string, month: number, day: number) {
  return db
    .select({
      id: customer.id,
      firstName: customer.firstName,
      email: customer.email,
      unsubscribeToken: customer.unsubscribeToken
    })
    .from(customer)
    .where(
      and(
        eq(customer.restaurantId, restaurantId),
        eq(customer.birthdayMonth, month),
        eq(customer.birthdayDay, day),
        isNull(customer.emailOptedOutAt)
      )
    );
}

/**
 * Whether this run has genuinely reached everyone, so it is safe to close.
 *
 * Asking the ledger rather than trusting the loop that just ran, because two
 * ticks can overlap: the second resumes the same run, finds every guest already
 * claimed, sends nothing, and would otherwise mark the day **done while the
 * first is still sending**. If that first tick then died, the guests it had not
 * reached would be stranded for a year — the exact failure resuming was added
 * to prevent, arriving by a different road.
 *
 * Two questions, and both are needed. A guest with no message row for this run
 * was never reached — including one whose claim was handed back after a rate
 * limit, since `releaseClaim` deletes the row. A `pending` row is a send in
 * flight right now. A `failed` row counts as reached: that is a settled
 * outcome, retried from the admin worklist rather than by this job.
 *
 * The same shape as the drain's `finishIfDrained`, for the same reason.
 */
async function runComplete(
  runId: string,
  restaurantId: string,
  month: number,
  day: number
): Promise<boolean> {
  const [unreached] = await db
    .select({ one: sql`1` })
    .from(customer)
    .where(
      and(
        eq(customer.restaurantId, restaurantId),
        eq(customer.birthdayMonth, month),
        eq(customer.birthdayDay, day),
        isNull(customer.emailOptedOutAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(message)
            .where(
              and(
                eq(message.runId, runId),
                eq(message.customerId, customer.id),
                eq(message.channel, 'email')
              )
            )
        )
      )
    )
    .limit(1);
  if (unreached) return false;

  const [inFlight] = await db
    .select({ id: message.id })
    .from(message)
    .where(and(eq(message.runId, runId), eq(message.status, 'pending')))
    .limit(1);
  return !inFlight;
}

/**
 * One tick. Never throws: it rides the same endpoint as the reminder and
 * review-request sequence, and a birthday failure must not cost a guest their
 * reminder.
 */
export async function runBirthdays(origin: string, now = new Date()): Promise<BirthdaySummary> {
  const summary: BirthdaySummary = { due: 0, sent: 0, failed: 0, errors: 0, stopped: false };
  const deadline = Date.now() + BIRTHDAY_DEADLINE_MS;
  let budget = BIRTHDAY_BATCH;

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

      const guests = await birthdayGuests(work.restaurant.id, today.month, today.day);

      // Claimed even when nobody has a birthday today, and deliberately so: the
      // run row is what records that this restaurant's day has been dealt with,
      // so a later tick the same day does no work rather than re-running the
      // query every hour until midnight.
      const runId = await claimDailyRun(work.campaignId, today.date, guests.length);
      // This restaurant's day is already finished. Null means *done*, not
      // merely taken — an unfinished run comes back so this tick continues it.
      if (!runId) continue;
      summary.due++;

      for (const guest of guests) {
        // Checked before the work, not after: crossing either limit means stop
        // and leave the run open, so the next tick picks these guests up. The
        // per-guest claim is what makes that safe to repeat.
        if (budget <= 0 || Date.now() >= deadline) {
          summary.stopped = true;
          break;
        }
        try {
          // Offer first, then the claim: a crash between them leaves an offer
          // the next tick adopts, rather than a stuck `pending` and a guest who
          // never gets their mail. Same order as the broadcast drain, and for
          // the same reason.
          const issued = await ensureOffer({
            restaurantId: work.restaurant.id,
            customerId: guest.id,
            campaignId: work.campaignId,
            runId,
            description: work.description,
            expiresAt: offerExpiry(work.expiryDays, work.restaurant),
            codePrefix: work.restaurant.codePrefix
          });

          const claimId = await claimBroadcastMessage({
            channel: 'email',
            kind: 'initial',
            recipient: guest.email,
            restaurantId: work.restaurant.id,
            customerId: guest.id,
            campaignId: work.campaignId,
            runId,
            offerId: issued.id
          });
          // Already reached in this run — the unique index on
          // (run_id, customer_id, channel) refusing a duplicate.
          if (!claimId) continue;

          const sent = await sendEmail(
            guest.email,
            birthdayEmail({
              restaurantName: work.restaurant.name,
              firstName: guest.firstName,
              offerDescription: work.description,
              offerCode: issued.code,
              offerUrl: `${origin}/offer/${issued.token}`,
              expiresAt: issued.expiresAt,
              timeZone: work.restaurant.timezone,
              unsubscribeUrl: `${origin}/unsubscribe?token=${guest.unsubscribeToken}`,
              contactEmail: work.restaurant.contactEmail ?? undefined,
              postalAddress: work.restaurant.address ?? undefined
            })
          );

          if (!sent.ok && sent.rateLimited) {
            // Nothing went out, so give the claim back rather than settling it
            // `failed` — a failed row satisfies the claim index for good, and
            // this guest would then never be retried for their own birthday.
            // The whole batch is behind the same limit, so stop here; the run
            // stays open and the next tick resumes it.
            await releaseClaim(claimId);
            summary.stopped = true;
            break;
          }

          budget--;
          if (sent.ok) summary.sent++;
          else summary.failed++;
          await settleMessage(claimId, {
            status: sent.ok ? 'sent' : 'failed',
            providerId: sent.ok ? sent.id : null,
            error: sent.ok ? null : sent.error
          });
          await sleep(GAP_MS);
        } catch (e) {
          // One guest's failure is not the restaurant's. The claim, if it was
          // taken, is swept by the drain's stale-pending sweep.
          summary.errors++;
          console.error(`birthdays: guest ${guest.id} failed: ${e instanceof Error ? e.message : e}`);
        }
      }

      // Two conditions, not one. `stopped` covers this tick giving up on
      // budget; `runComplete` covers another tick still working the same run.
      // A run closed early is treated as a finished day, and everyone it had
      // not reached waits a year.
      if (!summary.stopped && (await runComplete(runId, work.restaurant.id, today.month, today.day)))
        await finishRun(runId);
    } catch (e) {
      summary.errors++;
      console.error(
        `birthdays: restaurant ${work.restaurant.id} failed: ${e instanceof Error ? e.message : e}`
      );
    }
  }

  return summary;
}
