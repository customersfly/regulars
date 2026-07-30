import { and, eq, isNull } from 'drizzle-orm';
import { claimDailyRun, finishRun } from './broadcasts';
import { ensureOffer } from './broadcast-drain';
import { db } from './db';
import { campaign, customer, offerTemplate, restaurant } from './db/schema';
import { birthdayEmail } from './email/templates/birthday';
import { sendEmail } from './email/resend';
import { claimBroadcastMessage, offerExpiry, settleMessage } from './offers';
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

/** Guests are mailed one at a time, with a gap, to stay under provider limits. */
const GAP_MS = 500;

export interface BirthdaySummary {
  /** Restaurants whose local clock made them due this tick. */
  due: number;
  sent: number;
  failed: number;
  errors: number;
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

/** This restaurant's guests whose birthday is today, and who may be emailed. */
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
 * One tick. Never throws: it rides the same endpoint as the reminder and
 * review-request sequence, and a birthday failure must not cost a guest their
 * reminder.
 */
export async function runBirthdays(origin: string, now = new Date()): Promise<BirthdaySummary> {
  const summary: BirthdaySummary = { due: 0, sent: 0, failed: 0, errors: 0 };

  let live: Awaited<ReturnType<typeof activeBirthdayCampaigns>>;
  try {
    live = await activeBirthdayCampaigns();
  } catch (e) {
    console.error(`birthdays: could not list campaigns: ${e instanceof Error ? e.message : e}`);
    summary.errors++;
    return summary;
  }

  for (const work of live) {
    try {
      const today = todayInZone(now, work.restaurant.timezone);
      if (today.hour < BIRTHDAY_SEND_HOUR) continue;

      const guests = await birthdayGuests(work.restaurant.id, today.month, today.day);

      // Claimed even when nobody has a birthday today, and deliberately so: the
      // run row is what records that this restaurant's day has been dealt with,
      // so a later tick the same day does no work rather than re-running the
      // query every hour until midnight.
      const runId = await claimDailyRun(work.campaignId, today.date, guests.length);
      // Somebody else has today. Not an error — the guard doing its job.
      if (!runId) continue;
      summary.due++;

      for (const guest of guests) {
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
