import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, customer, message, offer, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { claimMessage, releaseClaim, settleMessage } from './offers';
import {
  cacheSmsOptOut,
  canEmail,
  canRequestReview,
  canSms,
  emailEligible,
  offerBlocksSend,
  sendsEmail,
  sendsSms,
  smsEligible
} from './sending';
import { consumeSendSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { reminderSms } from './sms/templates/reminder';
import { reviewRequestSms } from './sms/templates/review-request';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms, type SmsMessage } from './sms/twilio';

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
  /** Texts, counted apart from emails — one costs money and the other doesn't. */
  sentSms: number;
  failedSms: number;
  /** Claimed, then found ineligible before the send — see `stillEligible`. */
  skipped: number;
  /** Rows abandoned because something threw. The rest of the run continues. */
  errors: number;
}

const empty = (): RunSummary => ({
  due: 0,
  claimed: 0,
  sent: 0,
  failed: 0,
  sentSms: 0,
  failedSms: 0,
  skipped: 0,
  errors: 0
});

/** No row for this stage on this channel yet, in any state. */
function noRowOn(kind: 'reminder' | 'review-request', channel: 'email' | 'sms') {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(
        and(eq(message.offerId, offer.id), eq(message.kind, kind), eq(message.channel, channel))
      )
  );
}

/**
 * Offers still owed this stage on some channel the campaign sends it on.
 *
 * Without this the batch is picked purely by age, so once more than `BATCH`
 * offers are eligible at once the same already-sent rows win the limit on
 * every run — `claimMessage` rejects them all and the run does nothing, while
 * the offers behind them are never selected at all and eventually age out of
 * the window unmailed. The claim still decides who may send; this only stops
 * the batch being spent on rows that have already had their turn.
 *
 * "Owed on **some** channel", not "on all of them": once a stage can text as
 * well as mail, an offer whose email went out and whose text did not is still
 * owed the text, and a rule keyed on the email row alone would never select it
 * again. Guest eligibility is folded in for the same reason — a guest who never
 * consented to texts is not owed one, and treating them as owed would hold a
 * stage open forever.
 *
 * Uses `message_offer_kind_idx` on (offerId, kind).
 */
function stillOwed(kind: 'reminder' | 'review-request') {
  const arms = [
    // The email arm consults the knob too: 'sms' is a legal value of the
    // column's documented domain, and an arm that ignored it would keep
    // emailing a sequence somebody configured as text-only. The send legs
    // repeat the check against the fresher row, as they do for consent.
    and(
      inArray(campaign.sequenceChannels, ['email', 'both']),
      emailEligible(),
      noRowOn(kind, 'email')
    ),
    // Built only where a text could actually go out. An unconfigured
    // environment — every preview — would otherwise select SMS-owed rows that
    // `deliverSms` can neither send nor settle, and the same stuck rows would
    // win the age-ordered batch every hour, starving the ones behind them.
    isSmsConfigured()
      ? and(
          inArray(campaign.sequenceChannels, ['sms', 'both']),
          smsEligible(),
          noRowOn(kind, 'sms')
        )
      : undefined
  ].filter(Boolean);
  return arms.length > 1 ? or(...arms) : arms[0];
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
    .select({ offer, customer, restaurant, sequenceChannels: campaign.sequenceChannels })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    // The stages hang off the campaign that issued the offer — the welcome one
    // — because `kind` is the stage, not the campaign (decisions.md §6). This
    // join is the only way to ask whether they text.
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        isNull(offer.redeemedAt),
        gt(offer.expiresAt, now),
        gt(offer.issuedAt, reminderFrom),
        lte(offer.issuedAt, reminderTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        stillOwed('reminder')
      )
    )
    .orderBy(asc(offer.issuedAt))
    .limit(BATCH);
}

/** Offers redeemed yesterday, at restaurants that have a review link to send. */
async function dueReviewRequests(now: Date) {
  const { reviewFrom, reviewTo } = windows(now);
  return db
    .select({ offer, customer, restaurant, sequenceChannels: campaign.sequenceChannels })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        isNotNull(offer.redeemedAt),
        gt(offer.redeemedAt, reviewFrom),
        lte(offer.redeemedAt, reviewTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNotNull(restaurant.googleReviewUrl),
        stillOwed('review-request')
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
 * What one pass has learned about texting that every later row should respect.
 *
 * `exhausted` is per restaurant — the batch spans restaurants, and one
 * restaurant spending its own daily cap says nothing about the next row's.
 * `throttled` is provider-wide: a Twilio 429 applies to every text this pass
 * could still send, whoever it is for.
 */
interface SmsPassState {
  exhausted: Set<string>;
  throttled: boolean;
}

/**
 * The same stage by text. Its own function rather than a channel parameter on
 * `deliver`, because three of the steps genuinely differ: the budget is charged
 * *before* the claim, the number has to be parsed to E.164 first, and Twilio's
 * 21610 is an opt-out to cache rather than a delivery failure to record
 * (decisions.md §23).
 *
 * Returns whether the provider was called, which is what the caller paces on.
 */
async function deliverSms(
  row: Row,
  kind: 'reminder' | 'review-request',
  build: (row: Row) => SmsMessage,
  summary: RunSummary,
  now: Date,
  sms: SmsPassState
): Promise<boolean> {
  if (sms.throttled || sms.exhausted.has(row.restaurant.id)) return false;
  if (!canSms(row.restaurant, row.customer)) return false;
  // Before the budget, so an environment with no Twilio secrets cannot spend a
  // restaurant's daily texts proving it cannot text. `stillOwed` already
  // refuses to select SMS-owed rows when unconfigured; this is the belt for a
  // row the email arm selected.
  if (!isSmsConfigured()) return false;

  const to = toE164(row.customer.phone);
  if (!to) {
    // A number we cannot dial. Claimed and settled `skipped` rather than
    // returned from silently: a row that never settles re-matches `stillOwed`
    // on every hourly tick for the whole window, and — the batch being
    // age-ordered — wins a slot each time, starving the rows behind it. Not
    // `failed`: the number predates the signup form's E.164 validation and an
    // admin retry will not improve it. Mirrors the fan-out engine's rule.
    const id = await claimMessage({
      channel: 'sms',
      kind,
      recipient: row.customer.phone,
      restaurantId: row.restaurant.id,
      customerId: row.customer.id,
      campaignId: row.offer.campaignId,
      offerId: row.offer.id
    });
    if (id) {
      summary.claimed++;
      await settleMessage(id, { status: 'skipped', error: 'unusable phone number' });
      summary.skipped++;
    }
    return false;
  }

  // Before the claim, so a refusal writes no row: the guest is simply still
  // owed their text and a later pass picks them up once the window resets. The
  // per-restaurant note stops this pass re-asking for rows behind the same
  // exhausted ceiling — each ask is two subrequests that can only say no again.
  if (!(await consumeSendSmsBudget(row.restaurant.id))) {
    sms.exhausted.add(row.restaurant.id);
    return false;
  }

  // From here down, `held` means the tokens are still refundable, and the
  // `finally` is the single refund point for every way out that never billed
  // a Twilio call: a claim another pass already holds, a stale offer, a
  // provider throttle — and, crucially, a *throw*. `claimMessage` throws on
  // purpose, `attempt()` swallows the throw, and per-exit refunds left that
  // path leaking a token per error.
  let held = true;
  try {
    const id = await claimMessage({
      channel: 'sms',
      kind,
      // E.164 as dialled, so the ledger matches Twilio's own console.
      recipient: to,
      restaurantId: row.restaurant.id,
      customerId: row.customer.id,
      campaignId: row.offer.campaignId,
      offerId: row.offer.id
    });
    // Another pass claimed this stage between the select and here — the
    // tokens bought no send, and the `finally` returns them.
    if (!id) return false;
    summary.claimed++;

    if (!(await stillEligible(row.offer.id, kind, now))) {
      await settleMessage(id, { status: 'skipped', error: 'offer state changed before send' });
      summary.skipped++;
      return false;
    }

    const texted = await sendSms(to, build(row));
    if (texted.ok) {
      held = false;
      await settleMessage(id, { status: 'sent', providerId: texted.sid });
      summary.sentSms++;
    } else if (texted.rateLimited) {
      // Twilio declined on its own limits: nothing went out, nothing was
      // billed, the tokens stay refundable. Settling `failed` would block
      // this stage from ever being claimed again (see `claimMessage`), so the
      // claim is released and the pass stops texting — the row stays owed and
      // the next hourly pass resumes it.
      await releaseClaim(id);
      sms.throttled = true;
    } else if (texted.code === SMS_ERROR_OPTED_OUT) {
      // Not a failure: Twilio reporting a STOP we did not know about. The
      // call happened, so the tokens are spent. Cached so later stages skip
      // the call, and settled `skipped` so it never reaches the admin retry
      // worklist — a one-click re-send to somebody who opted out is a
      // compliance bug rather than a convenience.
      held = false;
      await cacheSmsOptOut(row.customer.id);
      await settleMessage(id, {
        status: 'skipped',
        error: `${SMS_ERROR_OPTED_OUT}: recipient opted out`
      });
      summary.skipped++;
    } else {
      held = false;
      await settleMessage(id, {
        status: 'failed',
        error: (texted.code ? `${texted.code}: ${texted.error}` : texted.error).slice(0, 200)
      });
      summary.failedSms++;
    }
    return true;
  } finally {
    if (held) await refundSendSmsBudget(row.restaurant.id);
  }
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
  const sms: SmsPassState = { exhausted: new Set(), throttled: false };

  const reminderRows = await dueReminders(now);
  reminders.due = reminderRows.length;
  for (const row of reminderRows) {
    // The SQL already filtered on the guest's consent and the restaurant's
    // pause, but the row was read a moment ago and either can change in that
    // moment. The offer's own state is re-read inside `deliver`. The knob is
    // re-read too: a sequence flipped to text-only mid-window must not keep
    // emailing.
    if (sendsEmail(row.sequenceChannels) && canEmail(row.restaurant, row.customer)) {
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

    // Both legs, in that order, for the same guest: the two channels are
    // separate claims over one offer, so a text still goes out to a guest whose
    // email bounced, and to one who unsubscribed from email but consented to
    // texts (the channels opt out independently — decisions.md §2).
    if (sendsSms(row.sequenceChannels)) {
      const attempted = await attempt(reminders, () =>
        deliverSms(
          row,
          'reminder',
          (r) =>
            reminderSms({
              restaurantName: r.restaurant.name,
              offerDescription: r.offer.description,
              code: r.offer.code,
              offerUrl: `${origin}/offer/${r.offer.token}`
            }),
          reminders,
          now,
          sms
        )
      );
      if (attempted) await sleep(GAP_MS);
    }
  }

  const reviewRows = await dueReviewRequests(now);
  reviewRequests.due = reviewRows.length;
  for (const row of reviewRows) {
    if (!canRequestReview(row.restaurant)) continue;
    if (sendsEmail(row.sequenceChannels) && canEmail(row.restaurant, row.customer)) {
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

    if (sendsSms(row.sequenceChannels)) {
      const attempted = await attempt(reviewRequests, () =>
        deliverSms(
          row,
          'review-request',
          (r) =>
            reviewRequestSms({
              restaurantName: r.restaurant.name,
              // The short redirect, never the restaurant's raw Google URL: that
              // one is arbitrary, often over ninety characters, and cannot be
              // trimmed without breaking it. See /review/[token].
              reviewUrl: `${origin}/review/${r.offer.token}`
            }),
          reviewRequests,
          now,
          sms
        )
      );
      if (attempted) await sleep(GAP_MS);
    }
  }

  return { reminders, reviewRequests };
}
