import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { campaignRun, customer, message, offer } from './db/schema';
import { sendEmail, type EmailMessage } from './email/resend';
import { claimBroadcastMessage, releaseClaim, settleMessage } from './offers';
import { ensureOfferItems, issueOffer, listOfferItems, type PlannedItem } from './offer-items';
import { generateOfferToken } from './codes';
import { cacheSmsOptOut, emailEligibleRow, smsEligibleRow } from './sending';
import { consumeSendSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms, type SmsMessage } from './sms/twilio';
import { uniqueViolationConstraint } from './validation';

/**
 * One run's worth of sending, for any campaign that fans out. Each caller
 * selects and claims its own run and hands the id in; the engine owns the
 * lifecycle, and a builder per channel is that channel being on.
 * See docs/decisions.md, "Fanning out is one engine".
 */

export interface IssuedOffer {
  id: string;
  token: string;
  /** Snapshot of the campaign's ordering-site promo code, when it has one. */
  promoCode: string | null;
}

/** A fan-out issues an offer carrying exactly one gift; the plural case is the welcome's alone. */
const singleItem = (planned: PlannedOffer): PlannedItem[] => [
  {
    templateId: planned.templateId,
    position: 0,
    description: planned.description,
    promoCode: planned.promoCode,
    orderingUrl: planned.orderingUrl
  }
];

/**
 * A recipient with its eligibility columns, so the engine can re-check a row
 * that went stale between the select and the send.
 */
export interface FanOutRecipient {
  id: string;
  email: string;
  name: string;
  unsubscribeToken: string;
  emailOptedOutAt: Date | null;
  /** As the guest typed it; the engine parses to E.164 before sending. */
  phone: string;
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
}

/** The columns a `due` query owes the engine, ready to spread into a select. */
export const recipientColumns = {
  id: customer.id,
  name: customer.name,
  email: customer.email,
  unsubscribeToken: customer.unsubscribeToken,
  emailOptedOutAt: customer.emailOptedOutAt,
  phone: customer.phone,
  smsConsentAt: customer.smsConsentAt,
  smsOptedOutAt: customer.smsOptedOutAt
} as const;

/** What to issue this recipient, when the send carries an offer. */
export interface PlannedOffer {
  /** The offer template the gift comes from — what the per-offer figures group by. */
  templateId: string;
  description: string;
  /** The campaign's ordering-site promo code, snapshotted onto each offer. */
  promoCode: string | null;
  /** The template's own link, snapshotted likewise; null means the restaurant's page. */
  orderingUrl: string | null;
}

/**
 * A run's send, described. `offer` is a value decided once from the campaign,
 * not per recipient, so the builders are handed exactly what it implies.
 */
export interface FanOutSpec<Offer extends PlannedOffer | null = PlannedOffer | null> {
  runId: string;
  campaignId: string;
  restaurantId: string;
  /**
   * Recipients this run has not reached, oldest first, at most `limit`. Must
   * exclude anyone already holding a message row for this run, or the run
   * restarts from the top every tick.
   */
  due(limit: number): Promise<FanOutRecipient[]>;
  /** What this run issues each recipient, or null for a send carrying none. */
  offer: Offer;
  /**
   * The email builder; its presence turns the channel on. At least one of
   * `email` and `sms` must be supplied, or the engine throws.
   */
  email?(recipient: FanOutRecipient, issued: Offer extends null ? null : IssuedOffer): EmailMessage;
  /** The text, on the same terms as `email`; both channels cite the one offer issued. */
  sms?(recipient: FanOutRecipient, issued: Offer extends null ? null : IssuedOffer): SmsMessage;
  /**
   * Asked every `stopCheckEvery` recipients: may this run still send? Returning
   * false stops the batch. Omit when nothing can revoke it mid-flight.
   */
  stillRunning?(): Promise<boolean>;
  /** Prefix for the per-recipient error log, e.g. 'broadcast' or 'birthdays'. */
  label: string;
}

export interface FanOutOptions {
  /** Most recipients to mail in this pass. */
  limit: number;
  /** Wall-clock stop, as an absolute `Date.now()` value. */
  deadline: number;
  /** Minimum spacing between send *starts*. */
  gapMs: number;
  /** How often to ask `stillRunning`. */
  stopCheckEvery?: number;
}

export interface FanOutResult {
  due: number;
  /**
   * Recipients this pass actually worked, whatever came of them: the cost, not
   * `sent + failed`. Counted per recipient, not per message.
   */
  attempted: number;
  /** Emails. */
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /**
   * Texts not attempted because the day's SMS spend was gone. Nothing was
   * claimed, so those recipients are still owed their text and the run stays open.
   */
  smsBudgetExhausted: boolean;
  /** Twilio declined a send on its own request limits mid-pass; same recovery as the budget. */
  smsRateLimited: boolean;
  errors: number;
  rateLimited: boolean;
  /** The batch ended early — deadline, rate limit, or `stillRunning` said no. */
  stopped: boolean;
  /** This call closed the run: nothing left, nothing in flight, CAS won. */
  finished: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * This recipient's offer for this run, creating it if it isn't there.
 *
 * Runs before the claim on purpose: a crash between the two leaves an offer
 * the next tick adopts, whereas claiming first would leave a stuck `pending`
 * and a guest who never gets their mail. The adopt is scoped to this run and
 * unconditional, since `offer_customer_active_uq` allows one row per pair.
 */
export async function ensureOffer(
  args: {
    restaurantId: string;
    customerId: string;
    campaignId: string;
    runId: string;
  },
  planned: PlannedOffer
): Promise<IssuedOffer> {
  const items = singleItem(planned);

  for (let attempt = 1; ; attempt++) {
    try {
      // Offer and gift in one statement; it returns everything the message
      // needs, so the per-recipient path stays at one query.
      const created = await issueOffer(
        { ...args, token: generateOfferToken(), runId: args.runId },
        items
      );
      return { id: created.id, token: created.token, promoCode: created.items[0].promoCode };
    } catch (e) {
      const constraint = uniqueViolationConstraint(e);
      if (constraint === null) throw e;
      if (constraint.includes('offer_customer_active')) {
        // The full unique index guarantees at most one row per (customer,
        // send), so customer + run names it exactly.
        const [existing] = await db
          .select({ id: offer.id, token: offer.token })
          .from(offer)
          .where(and(eq(offer.customerId, args.customerId), eq(offer.runId, args.runId)))
          .limit(1);
        if (existing) {
          // Top the adopted offer up before reading its gift back: an offer
          // with no gift is a page that 404s at the guest.
          await ensureOfferItems(existing.id, items);
          const [gift] = await listOfferItems(existing.id);
          return { ...existing, promoCode: gift?.promoCode ?? planned.promoCode };
        }
        // Conflicted a moment ago and gone now: deleted from under us. The
        // next tick's insert goes through cleanly.
        throw e;
      }
      // A token collision — vanishingly rare, retry with fresh values.
      if (attempt >= 3) throw e;
    }
  }
}

/**
 * Closes the run only once nothing is due and nothing is in flight: another
 * sender may still be mid-list, and a closed run is never resumed. The CAS on
 * `status = 'running'` makes exactly one caller the winner.
 */
async function finishIfDrained(spec: FanOutSpec<PlannedOffer | null>): Promise<boolean> {
  const remaining = await spec.due(1);
  if (remaining.length > 0) return false;

  const [inFlight] = await db
    .select({ id: message.id })
    .from(message)
    .where(and(eq(message.runId, spec.runId), eq(message.status, 'pending')))
    .limit(1);
  if (inFlight) return false;

  const won = await db
    .update(campaignRun)
    .set({ status: 'done', finishedAt: new Date() })
    .where(and(eq(campaignRun.id, spec.runId), eq(campaignRun.status, 'running')))
    .returning({ id: campaignRun.id });
  return won.length > 0;
}

/**
 * One pass over a run: issue, claim, pace, send, settle, then close the run if
 * it is genuinely done. Never throws for a single recipient.
 */
export async function fanOutRun<Offer extends PlannedOffer | null>(
  spec: FanOutSpec<Offer>,
  opts: FanOutOptions
): Promise<FanOutResult> {
  const result: FanOutResult = {
    due: 0,
    attempted: 0,
    sent: 0,
    failed: 0,
    sentSms: 0,
    failedSms: 0,
    smsBudgetExhausted: false,
    smsRateLimited: false,
    errors: 0,
    rateLimited: false,
    stopped: false,
    finished: false
  };

  if (!spec.email && !spec.sms) {
    // A run with no channel would claim nothing, send nothing, and stay due forever.
    throw new Error(`${spec.label}: a fan-out needs at least one channel builder`);
  }

  // Asked once per pass: an environment with no Twilio secrets (every preview)
  // must not claim SMS rows it cannot settle. The recipients simply stay due.
  const canText = Boolean(spec.sms) && isSmsConfigured();

  const rows = await spec.due(opts.limit);
  result.due = rows.length;

  // Earliest the next send may *start*, so the provider's own latency counts
  // toward the interval rather than a flat sleep being added to it.
  let nextSlot = Date.now();
  let sinceStopCheck = 0;

  for (const row of rows) {
    if (Date.now() > opts.deadline) {
      result.stopped = true;
      break;
    }

    // So "Stop sending" and a pause take effect mid-batch, not at its end.
    if (spec.stillRunning && ++sinceStopCheck > (opts.stopCheckEvery ?? 20)) {
      sinceStopCheck = 0;
      if (!(await spec.stillRunning())) {
        result.stopped = true;
        break;
      }
    }

    // Re-checked against the row the batch selected: rows go stale between a
    // select and a send. The pause is `stillRunning`'s job, not these.
    const wantsEmail = Boolean(spec.email) && emailEligibleRow(row);
    const wantsSms =
      canText && !result.smsBudgetExhausted && !result.smsRateLimited && smsEligibleRow(row);

    // Parsed before the budget so an undialable number cannot consume it.
    const smsTo = wantsSms ? toE164(row.phone) : null;

    // Budget is consumed before the offer is minted: a refusal on a text-only
    // recipient must leave nothing behind, and a refused recipient stays due.
    // `smsBudgetHeld` means "still refundable"; only a billed Twilio call flips
    // it to false, and the `finally` below is the one refund point.
    let smsBudgetHeld = false;
    if (wantsSms && smsTo) {
      smsBudgetHeld = await consumeSendSmsBudget(spec.restaurantId);
      if (!smsBudgetHeld) result.smsBudgetExhausted = true;
    }

    // A real send when the budget is held, or the `skipped` row an undialable
    // number is owed regardless, or the run would never close.
    const smsLegOpen = wantsSms && (smsBudgetHeld || !smsTo);

    // No open channel, no work — and, critically, no offer.
    if (!wantsEmail && !smsLegOpen) continue;

    result.attempted++;

    try {
      let issued: IssuedOffer | null = null;
      if (spec.offer) {
        issued = await ensureOffer(
          {
            restaurantId: spec.restaurantId,
            customerId: row.id,
            campaignId: spec.campaignId,
            runId: spec.runId
          },
          spec.offer
        );
      }

      // `issued` is non-null exactly when `spec.offer` is, a correlation
      // TypeScript cannot re-derive inside this generic.
      const forBuilder = issued as Offer extends null ? null : IssuedOffer;

      if (wantsEmail) {
        const claimId = await claimBroadcastMessage({
          channel: 'email',
          kind: 'initial',
          recipient: row.email,
          restaurantId: spec.restaurantId,
          customerId: row.id,
          campaignId: spec.campaignId,
          runId: spec.runId,
          offerId: issued?.id ?? null
        });
        // Another sender reached them first. Not an error, and not paced either.
        if (claimId) {
          const wait = nextSlot - Date.now();
          if (wait > 0) await sleep(wait);
          nextSlot = Date.now() + opts.gapMs;

          const sent = await sendEmail(row.email, spec.email!(row, forBuilder));

          if (!sent.ok && sent.rateLimited) {
            // Nothing went out: give the claim back and stop, since the whole
            // batch is behind the same limit.
            await releaseClaim(claimId);
            result.rateLimited = true;
            result.stopped = true;
            break;
          }

          await settleMessage(claimId, {
            status: sent.ok ? 'sent' : 'failed',
            providerId: sent.ok ? (sent.id ?? null) : null,
            error: sent.ok ? null : (sent.error ?? null)
          });
          if (sent.ok) result.sent++;
          else result.failed++;
        }
      }

      if (smsLegOpen) {
        if (!smsTo) {
          // Claimed and settled `skipped`, not skipped outright: a recipient
          // with no row is due again every tick. Not `failed`, because a retry
          // would not improve the number.
          const claimId = await claimBroadcastMessage({
            channel: 'sms',
            kind: 'initial',
            recipient: row.phone,
            restaurantId: spec.restaurantId,
            customerId: row.id,
            campaignId: spec.campaignId,
            runId: spec.runId,
            offerId: issued?.id ?? null
          });
          if (claimId) {
            await settleMessage(claimId, { status: 'skipped', error: 'unusable phone number' });
          }
        } else {
          // An open leg here holds a token and owes a send.
          const claimId = await claimBroadcastMessage({
            channel: 'sms',
            kind: 'initial',
            // E.164 as dialled: the value Twilio's console shows, and the ledger has to match it.
            recipient: smsTo,
            restaurantId: spec.restaurantId,
            customerId: row.id,
            campaignId: spec.campaignId,
            runId: spec.runId,
            offerId: issued?.id ?? null
          });
          if (claimId) {
            const wait = nextSlot - Date.now();
            if (wait > 0) await sleep(wait);
            nextSlot = Date.now() + opts.gapMs;

            const texted = await sendSms(smsTo, spec.sms!(row, forBuilder));

            if (texted.ok) {
              // Billed: the tokens are spent, whatever happens after.
              smsBudgetHeld = false;
              await settleMessage(claimId, { status: 'sent', providerId: texted.sid });
              result.sentSms++;
            } else if (texted.rateLimited) {
              // Nothing billed: release the claim and skip the rest of the
              // pass's texts. The emails behind it continue; the throttle is
              // on the SMS API alone.
              await releaseClaim(claimId);
              result.smsRateLimited = true;
            } else if (texted.code === SMS_ERROR_OPTED_OUT) {
              // The guest replied STOP: an opt-out we did not know about, and
              // the call was billed. Cached, and settled `skipped` rather than
              // `failed` so it never reaches the admin retry worklist.
              smsBudgetHeld = false;
              await cacheSmsOptOut(row.id);
              await settleMessage(claimId, {
                status: 'skipped',
                error: `${SMS_ERROR_OPTED_OUT}: recipient opted out`
              });
            } else if (texted.skipped) {
              // Twilio was never reached, so the tokens stay refundable; settle
              // so the run can close.
              await settleMessage(claimId, { status: 'skipped', error: 'sms not configured' });
            } else {
              // The call happened, the tokens are spent.
              smsBudgetHeld = false;
              await settleMessage(claimId, {
                status: 'failed',
                error: (texted.code ? `${texted.code}: ${texted.error}` : texted.error).slice(
                  0,
                  200
                )
              });
              result.failedSms++;
            }
          }
          // A lost claim leaves the tokens refundable; the `finally` returns them.
        }
      }
    } catch (e) {
      result.errors++;
      console.error(
        `${spec.label}: ${spec.runId}/${row.id} failed: ${e instanceof Error ? e.message : e}`
      );
    } finally {
      // The one refund point for every exit that did not spend the tokens on a billed call.
      if (smsBudgetHeld) await refundSendSmsBudget(spec.restaurantId);
    }
  }

  // Asked even when the batch stopped early: `finishIfDrained` reads the ledger, not this loop.
  result.finished = await finishIfDrained(spec as FanOutSpec<PlannedOffer | null>);
  return result;
}
