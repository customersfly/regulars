import { and, asc, eq, gt, isNotNull, isNull, lte } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { claimMessage, settleMessage } from './offers';
import { canEmail, canRequestReview } from './sending';

/**
 * The scheduled half of the message sequence (functional spec §4): a reminder
 * four days after an offer is issued if it is still unredeemed, and a review
 * request the day after it is redeemed. The welcome send is immediate and lives
 * in the signup action; these two are the ones that need a clock.
 */

/** Per kind, per run. Small on purpose — see the pacing note on `send`. */
const BATCH = 15;

/**
 * Resend's default account limit is around two requests a second. Sequential
 * awaits alone would outrun it, and a 429 here is expensive rather than merely
 * slow: the send settles as `failed`, and a failed row blocks that stage from
 * ever being claimed again (deliberately — see `claimMessage`).
 */
const GAP_MS = 500;

const DAY_MS = 86_400_000;

export interface RunSummary {
  due: number;
  claimed: number;
  sent: number;
  failed: number;
}

const empty = (): RunSummary => ({ due: 0, claimed: 0, sent: 0, failed: 0 });

/**
 * Windows are plain UTC, with no timezone conversion, because each one is
 * anchored to something the guest themselves did at a human local hour — a
 * signup, a redemption. Adding 96 or 24 hours lands at that same local hour by
 * construction. Converting to the restaurant's zone would actually be worse: it
 * would bunch every restaurant's sends into one local moment.
 *
 * Both windows are bounded *below* as well as above. Without that, the first
 * run after deploy would mail every unredeemed offer ever issued, and a run
 * after downtime would do the same. The cost is honest and worth knowing: if
 * the cron is down for more than a day, the offers that fell past the lower
 * bound never get their reminder. They show up as absent rows, not as errors.
 */
function windows(now: Date) {
  return {
    reminderFrom: new Date(now.getTime() - 5 * DAY_MS),
    reminderTo: new Date(now.getTime() - 4 * DAY_MS),
    reviewFrom: new Date(now.getTime() - 2 * DAY_MS),
    reviewTo: new Date(now.getTime() - 1 * DAY_MS)
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Offers issued four days ago whose guest still hasn't redeemed.
 *
 * Demo restaurants are excluded: spec §8 says the reminder and review-request
 * emails are not sent on their real multi-day schedule during the demo, which
 * is what the on-screen previews at /demo/messages exist for.
 */
async function dueReminders(now: Date) {
  const { reminderFrom, reminderTo } = windows(now);
  return db
    .select({ offer, customer, restaurant })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(
      and(
        isNull(offer.redeemedAt),
        gt(offer.expiresAt, now),
        gt(offer.issuedAt, reminderFrom),
        lte(offer.issuedAt, reminderTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNull(customer.emailOptedOutAt)
      )
    )
    .orderBy(asc(offer.issuedAt))
    .limit(BATCH);
}

/** Offers redeemed yesterday, at restaurants that have a review link to send. */
async function dueReviewRequests(now: Date) {
  const { reviewFrom, reviewTo } = windows(now);
  return db
    .select({ offer, customer, restaurant })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(
      and(
        isNotNull(offer.redeemedAt),
        gt(offer.redeemedAt, reviewFrom),
        lte(offer.redeemedAt, reviewTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNotNull(restaurant.googleReviewUrl),
        isNull(customer.emailOptedOutAt)
      )
    )
    .orderBy(asc(offer.redeemedAt))
    .limit(BATCH);
}

type Row = Awaited<ReturnType<typeof dueReminders>>[number];

/**
 * Claim, send, settle — in that order, for one row. The claim is what makes
 * this safe to run again: a stage already claimed returns null and is skipped,
 * so a re-run mails nobody twice.
 */
async function deliver(
  row: Row,
  kind: 'reminder' | 'review-request',
  build: (row: Row) => ReturnType<typeof reminderEmail>,
  summary: RunSummary
): Promise<boolean> {
  const id = await claimMessage({
    channel: 'email',
    kind,
    recipient: row.customer.email,
    restaurantId: row.restaurant.id,
    customerId: row.customer.id,
    campaignId: row.offer.campaignId,
    offerId: row.offer.id
  });
  if (!id) return false;
  summary.claimed++;

  const sent = await sendEmail(row.customer.email, build(row));
  await settleMessage(id, {
    status: sent.ok ? 'sent' : 'failed',
    providerId: sent.ok ? (sent.id ?? null) : null,
    error: sent.ok ? null : (sent.error ?? null)
  });
  if (sent.ok) summary.sent++;
  else summary.failed++;
  return true;
}

/**
 * Runs both stages. `origin` builds the links in the mail, so it has to be the
 * public origin of the deployment rather than anything derived from the cron
 * caller's own request.
 */
export async function runSequence(
  origin: string,
  now = new Date()
): Promise<{ reminders: RunSummary; reviewRequests: RunSummary }> {
  const reminders = empty();
  const reviewRequests = empty();

  const reminderRows = await dueReminders(now);
  reminders.due = reminderRows.length;
  for (const row of reminderRows) {
    // The SQL already filtered on these, but the row was read a moment ago and
    // a guest can unsubscribe in that moment. Re-checking costs nothing and
    // keeps the decision in one place.
    if (!canEmail(row.restaurant, row.customer)) continue;
    const attempted = await deliver(
      row,
      'reminder',
      (r) =>
        reminderEmail({
          restaurantName: r.restaurant.name,
          firstName: r.customer.firstName,
          offerDescription: r.offer.description,
          code: r.offer.code,
          offerUrl: `${origin}/offer/${r.offer.token}`,
          expiresAt: r.offer.expiresAt,
          timeZone: r.restaurant.timezone,
          unsubscribeUrl: `${origin}/unsubscribe?token=${r.customer.unsubscribeToken}`,
          contactEmail: r.restaurant.contactEmail ?? undefined
        }),
      reminders
    );
    if (attempted) await sleep(GAP_MS);
  }

  const reviewRows = await dueReviewRequests(now);
  reviewRequests.due = reviewRows.length;
  for (const row of reviewRows) {
    if (!canEmail(row.restaurant, row.customer)) continue;
    if (!canRequestReview(row.restaurant)) continue;
    const attempted = await deliver(
      row,
      'review-request',
      (r) =>
        reviewRequestEmail({
          restaurantName: r.restaurant.name,
          firstName: r.customer.firstName,
          // canRequestReview already proved this is set.
          reviewUrl: r.restaurant.googleReviewUrl!,
          unsubscribeUrl: `${origin}/unsubscribe?token=${r.customer.unsubscribeToken}`,
          contactEmail: r.restaurant.contactEmail ?? undefined
        }),
      reviewRequests
    );
    if (attempted) await sleep(GAP_MS);
  }

  return { reminders, reviewRequests };
}
