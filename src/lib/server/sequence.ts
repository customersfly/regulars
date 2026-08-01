import { and, asc, eq, gt, isNotNull, isNull, lte, notExists, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, message, offer, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { claimMessage, settleMessage } from './offers';
import { canEmail, canRequestReview, offerBlocksSend } from './sending';

/**
 * The scheduled half of the message sequence (functional spec §4): a reminder
 * four days after an offer is issued if it is still unredeemed, and a review
 * request the day after it is redeemed. The welcome send is immediate and lives
 * in the signup action; these two are the ones that need a clock.
 */

/** Per kind, per run. Small on purpose — see the pacing note on `send`. */
const BATCH = 15;

/**
 * Resend's documented limit is 10 requests a second per team, so this is far
 * more conservative than it needs to be — deliberately. This stage sends at
 * most 30 emails an hour and has no throughput pressure whatsoever, while a
 * 429 here is expensive rather than merely slow: the send settles as `failed`,
 * and a failed row blocks that stage from ever being claimed again (see
 * `claimMessage`). The broadcast drain, which does care about throughput,
 * paces from the real limit instead.
 */
const GAP_MS = 500;

const DAY_MS = 86_400_000;

export interface RunSummary {
  due: number;
  claimed: number;
  sent: number;
  failed: number;
  /** Claimed, then found ineligible before the send — see `stillEligible`. */
  skipped: number;
  /** Rows abandoned because something threw. The rest of the run continues. */
  errors: number;
}

const empty = (): RunSummary => ({ due: 0, claimed: 0, sent: 0, failed: 0, skipped: 0, errors: 0 });

/**
 * Offers that already have a row for this stage, in any state.
 *
 * Without this the batch is picked purely by age, so once more than `BATCH`
 * offers are eligible at once the same already-sent rows win the limit on
 * every run — `claimMessage` rejects them all and the run does nothing, while
 * the offers behind them are never selected at all and eventually age out of
 * the window unmailed. The claim still decides who may send; this only stops
 * the batch being spent on rows that have already had their turn.
 *
 * Uses `message_offer_kind_idx` on (offerId, kind).
 */
function alreadyHandled(kind: 'reminder' | 'review-request') {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(
        and(
          eq(message.offerId, offer.id),
          eq(message.kind, kind),
          eq(message.channel, 'email')
        )
      )
  );
}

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
        isNull(customer.emailOptedOutAt),
        alreadyHandled('reminder')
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
        isNull(customer.emailOptedOutAt),
        alreadyHandled('review-request')
      )
    )
    .orderBy(asc(offer.redeemedAt))
    .limit(BATCH);
}

type Row = Awaited<ReturnType<typeof dueReminders>>[number];

/**
 * Whether the offer still deserves this stage, read fresh.
 *
 * The batch was selected seconds ago and is worked through one row at a time,
 * so an offer can be redeemed — or a redemption undone by an admin — in the
 * gap. Without this a guest who redeems mid-batch is told their gift is still
 * waiting. The row-level re-check above only covers the guest's own consent
 * and the restaurant's pause; this covers the offer itself.
 */
async function stillEligible(offerId: string, kind: 'reminder' | 'review-request', now: Date) {
  const [fresh] = await db
    .select({ redeemedAt: offer.redeemedAt, expiresAt: offer.expiresAt })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  if (!fresh) return false;
  // The rule itself lives in sending.ts, because the admin retry path asks the
  // same question of a row it already holds. Only the fresh re-read is local.
  // `now` is the run's clock, not `new Date()`: the due queries already
  // answered as of that instant, and a second clock here re-decides expiry
  // mid-batch — invisible in production, where the two are milliseconds
  // apart, but it makes the run's outcome a function of two times, not one.
  return offerBlocksSend(kind, fresh, now) === null;
}

/**
 * Claim, re-check, send, settle — in that order, for one row. The claim is what
 * makes this safe to run again: a stage already claimed returns null and is
 * skipped, so a re-run mails nobody twice.
 */
async function deliver(
  row: Row,
  kind: 'reminder' | 'review-request',
  build: (row: Row) => ReturnType<typeof reminderEmail>,
  summary: RunSummary,
  now: Date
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

  if (!(await stillEligible(row.offer.id, kind, now))) {
    // Settled rather than deleted: the row is the record that this stage was
    // considered and consciously not sent, and leaving it in place stops a
    // later run reconsidering an offer whose moment has passed.
    await settleMessage(id, { status: 'skipped', error: 'offer state changed before send' });
    summary.skipped++;
    return false;
  }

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
 * Runs one row's delivery, keeping a failure to that row.
 *
 * `claimMessage` throws on purpose — a claim it could not write is a send that
 * must not happen — but a transient database error on one guest is no reason
 * to abandon the other fourteen, the whole second stage, and the demo purge
 * that runs after this. The row simply goes unclaimed and next run picks it up.
 */
async function attempt(summary: RunSummary, run: () => Promise<boolean>): Promise<boolean> {
  try {
    return await run();
  } catch (e) {
    summary.errors++;
    console.error(`sequence: row failed: ${e instanceof Error ? e.message : e}`);
    return false;
  }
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
    // The SQL already filtered on the guest's consent and the restaurant's
    // pause, but the row was read a moment ago and either can change in that
    // moment. The offer's own state is re-read inside `deliver`.
    if (!canEmail(row.restaurant, row.customer)) continue;
    const attempted = await attempt(reminders, () =>
      deliver(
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
            contactEmail: r.restaurant.contactEmail ?? undefined,
            postalAddress: r.restaurant.address ?? undefined
          }),
        reminders,
        now
      )
    );
    if (attempted) await sleep(GAP_MS);
  }

  const reviewRows = await dueReviewRequests(now);
  reviewRequests.due = reviewRows.length;
  for (const row of reviewRows) {
    if (!canEmail(row.restaurant, row.customer)) continue;
    if (!canRequestReview(row.restaurant)) continue;
    const attempted = await attempt(reviewRequests, () =>
      deliver(
        row,
        'review-request',
        (r) =>
          reviewRequestEmail({
            restaurantName: r.restaurant.name,
            firstName: r.customer.firstName,
            // canRequestReview already proved this is set.
            reviewUrl: r.restaurant.googleReviewUrl!,
            unsubscribeUrl: `${origin}/unsubscribe?token=${r.customer.unsubscribeToken}`,
            contactEmail: r.restaurant.contactEmail ?? undefined,
            postalAddress: r.restaurant.address ?? undefined
          }),
        reviewRequests,
        now
      )
    );
    if (attempted) await sleep(GAP_MS);
  }

  return { reminders, reviewRequests };
}
