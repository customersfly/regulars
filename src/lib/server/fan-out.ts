import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { campaignRun, customer, message, offer } from './db/schema';
import { deliver, heldBudget, Pacer, runLedger, sendBudget, type SmsBudget } from './delivery';
import { isEmailConfigured } from './email/resend';
import { compose, type Message, type Sender } from './messages';
import { ensureOfferItems, issueOffer, listOfferItems, type PlannedItem } from './offer-items';
import { generateToken } from './codes';
import { emailEligibleRow, smsEligibleRow } from './sending';
import { toE164 } from './sms/phone';
import { isSmsConfigured } from './sms/twilio';
import { uniqueViolationConstraint } from './validation';
import { logError } from './log';

/**
 * One run's worth of sending, for any campaign that fans out. Each caller
 * selects and claims its own run and hands the id in; the engine owns the
 * lifecycle, and every leg goes through `deliver`.
 * See docs/decisions.md, "Every send is one leg through `deliver`".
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
 * not per recipient, so `message` is handed exactly what it implies.
 */
export interface FanOutSpec<Offer extends PlannedOffer | null = PlannedOffer | null> {
  runId: string;
  campaignId: string;
  restaurantId: string;
  /** Who the message comes from; the restaurant row satisfies it. */
  sender: Sender;
  /** The public origin the message's links point at. */
  origin: string;
  /**
   * Recipients this run has not reached, oldest first, at most `limit`. Must
   * exclude anyone already holding a message row for this run, or the run
   * restarts from the top every tick.
   */
  due(limit: number): Promise<FanOutRecipient[]>;
  /** What this run issues each recipient, or null for a send carrying none. */
  offer: Offer;
  /** The channels this run sends on. At least one, or the engine throws. */
  channels: { email: boolean; sms: boolean };
  /**
   * What each recipient is sent, given the offer issued to them; both channels
   * cite it. The recipient's own name and links are `compose`'s to add.
   */
  message(issued: Offer extends null ? null : IssuedOffer): Message;
  /**
   * Asked every `STOP_CHECK_EVERY` recipients: may this run still send? Returning
   * false stops the batch. Omit when nothing can revoke it mid-flight.
   */
  stillRunning?(): Promise<boolean>;
  /** Prefix for the per-recipient error log, e.g. 'broadcast' or 'birthdays'. */
  label: string;
}

/**
 * The default spacing between send starts: a ceiling of 8/s, under Resend's 10
 * requests/second per team. Insurance for the day the provider is fast.
 */
const GAP_MS = 125;

/** How often the loop asks `stillRunning`: the most guests mailed after a stop. */
const STOP_CHECK_EVERY = 20;

export interface FanOutOptions {
  /** Most recipients to mail in this pass. */
  limit: number;
  /** Wall-clock stop, as an absolute `Date.now()` value. */
  deadline: number;
  /** Minimum spacing between send *starts*; `GAP_MS` when omitted. */
  gapMs?: number;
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

/** A pass that did nothing, for a caller that stops before the engine runs. */
export const emptyFanOut = (): FanOutResult => ({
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
});

/**
 * This recipient's offer for this run, creating it if it isn't there.
 *
 * Runs before the claim on purpose: a crash between the two leaves an offer
 * the next tick adopts, whereas claiming first would leave a stuck `pending`
 * and a guest who never gets their mail. The adopt is scoped to this run and
 * unconditional, since `offer_customer_active_uq` allows one row per pair.
 */
async function ensureOffer(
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
      const created = await issueOffer({ ...args, token: generateToken() }, items);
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
  const result = emptyFanOut();

  if (!spec.channels.email && !spec.channels.sms) {
    // A run with no channel would claim nothing, send nothing, and stay due forever.
    throw new Error(`${spec.label}: a fan-out needs at least one channel`);
  }

  // Asked once per pass: an environment without a provider's secrets (every
  // preview) must not claim rows it cannot settle. The recipients stay due.
  const canEmail = spec.channels.email && isEmailConfigured();
  const canText = spec.channels.sms && isSmsConfigured();

  const rows = await spec.due(opts.limit);
  result.due = rows.length;

  const pacer = new Pacer(opts.gapMs ?? GAP_MS);
  let sinceStopCheck = 0;

  for (const row of rows) {
    if (Date.now() > opts.deadline) {
      result.stopped = true;
      break;
    }

    // So "Stop sending" and a pause take effect mid-batch, not at its end.
    if (spec.stillRunning && ++sinceStopCheck > STOP_CHECK_EVERY) {
      sinceStopCheck = 0;
      if (!(await spec.stillRunning())) {
        result.stopped = true;
        break;
      }
    }

    // Re-checked against the row the batch selected: rows go stale between a
    // select and a send. The pause is `stillRunning`'s job, not these.
    const wantsEmail = canEmail && emailEligibleRow(row);
    const wantsSms =
      canText && !result.smsBudgetExhausted && !result.smsRateLimited && smsEligibleRow(row);

    // The text's budget is taken before the offer is minted: a refusal on a
    // text-only recipient must leave nothing behind, and a refused recipient
    // stays due. An undialable number needs no budget; it is owed a `skipped`
    // row regardless, or the run would never close.
    const budget = sendBudget(spec.restaurantId);
    const dialable = wantsSms && toE164(row.phone) !== null;
    let smsBudget: SmsBudget | null = null;
    if (dialable) {
      if ((await budget.take(row.phone)) === true) smsBudget = heldBudget(budget);
      else result.smsBudgetExhausted = true;
    }
    const smsLegOpen = wantsSms && (smsBudget !== null || !dialable);

    // No open channel, no work and, critically, no offer.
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
      const composed = compose(
        spec.message(issued as Offer extends null ? null : IssuedOffer),
        spec.sender,
        row,
        spec.origin
      );
      const claim = {
        kind: 'initial',
        restaurantId: spec.restaurantId,
        customerId: row.id,
        campaignId: spec.campaignId,
        runId: spec.runId,
        offerId: issued?.id ?? null
      } as const;

      if (wantsEmail) {
        const sent = await deliver({
          channel: 'email',
          to: row.email,
          render: composed.email,
          ledger: runLedger({ ...claim, channel: 'email' }),
          pacer
        });
        if (sent.status === 'sent') result.sent++;
        else if (sent.status === 'failed') result.failed++;
        else if (sent.status === 'unsent') {
          // Nothing went out and the whole batch is behind the same limit.
          result.rateLimited = true;
          result.stopped = true;
          break;
        }
      }

      if (smsLegOpen) {
        // The leg owns the held tokens from here, refund included.
        const held = smsBudget ?? budget;
        smsBudget = null;
        const texted = await deliver({
          channel: 'sms',
          phone: row.phone,
          customerId: row.id,
          budget: held,
          render: composed.sms,
          ledger: runLedger({ ...claim, channel: 'sms' }),
          pacer
        });
        if (texted.status === 'sent') result.sentSms++;
        else if (texted.status === 'failed') result.failedSms++;
        // The emails behind it continue; the throttle is on the SMS API alone.
        else if (texted.status === 'unsent') result.smsRateLimited = true;
      }
    } catch (e) {
      result.errors++;
      logError(`${spec.label}: ${spec.runId}/${row.id} failed`, e);
    } finally {
      // Tokens taken for a text that never got its leg: an email throttle or a throw before it.
      if (smsBudget) await smsBudget.refund();
    }
  }

  // Asked even when the batch stopped early: `finishIfDrained` reads the ledger, not this loop.
  result.finished = await finishIfDrained(spec as FanOutSpec<PlannedOffer | null>);
  return result;
}
