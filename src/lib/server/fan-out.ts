import { and, asc, eq, exists, notExists, sql, type SQL } from 'drizzle-orm';
import { db } from './db';
import { campaign, campaignRun, customer, message, offer } from './db/schema';
import {
  claimLedger,
  countLeg,
  deliver,
  heldBudget,
  noSends,
  sendBudget,
  type Channel,
  type SendCounts,
  type SmsBudget
} from './delivery';
import { Pacer, RUN_GAP_MS } from './pacer';
import { isEmailConfigured } from './email/resend';
import { compose, type Gift, type Message, type Sender } from './messages';
import { ensureOfferItems, issueOrAdopt, listOfferItems } from './offer-items';
import { owedColumns, owedOn, sendsEmail, sendsSms, type OpenChannels } from './sending';
import { toE164 } from '#lib/phone.js';
import { isSmsConfigured } from './sms/twilio';
import { logError } from './log';

/**
 * One pass over a `campaign_run`, for a broadcast or a day's birthdays: select
 * who the run still owes, issue their offer, send each leg through `deliver`,
 * and close the run once nothing is owed or in flight. The caller claims the
 * run and says who it is for.
 */

export interface IssuedOffer {
  id: string;
  token: string;
  /**
   * The gift as the offer snapshots it. A message cites this, never the
   * template: an adopted offer keeps the words and code it was minted with,
   * whatever the owner has changed since.
   */
  gift: Gift;
}

/** What to issue each recipient, when the send carries an offer. */
export interface PlannedOffer {
  /** The offer template the gift comes from: what the per-offer figures group by. */
  templateId: string;
  description: string;
  promoCode: string | null;
  /** The template's own link; null means the restaurant's page. */
  orderingUrl: string | null;
}

/**
 * This recipient's offer for this run, issued or adopted. Called before the
 * claim on purpose: a crash between the two leaves an offer the next pass
 * adopts, whereas claiming first would leave a stuck `pending` and a guest who
 * never gets their message. `offer_customer_active_uq` allows one per customer per run.
 */
export async function issueRunOffer(
  scope: { restaurantId: string; customerId: string; campaignId: string; runId: string },
  planned: PlannedOffer
): Promise<IssuedOffer> {
  // Exactly one gift: an offer with a choice of several is the welcome's alone.
  const items = [{ ...planned, position: 0 }];

  const result = await issueOrAdopt(scope, items, async () => {
    const [existing] = await db
      .select({ id: offer.id, token: offer.token })
      .from(offer)
      .where(and(eq(offer.customerId, scope.customerId), eq(offer.runId, scope.runId)))
      .limit(1);
    return existing;
  });

  if ('created' in result) {
    const {
      id,
      token,
      items: [gift]
    } = result.created;
    return { id, token, gift };
  }

  // Top the adopted offer up before reading its gift back: an offer with no
  // gift is a page that 404s at the guest.
  const { id, token } = result.adopted;
  await ensureOfferItems(id, items);
  const [gift] = await listOfferItems(id);
  return { id, token, gift: gift ?? planned };
}

export interface FanOutSpec {
  runId: string;
  campaignId: string;
  /** The restaurant row satisfies it. */
  restaurant: Sender & { id: string };
  /** The public origin the message's links point at. */
  origin: string;
  /** The campaign's `channels`. */
  channels: string;
  /** Everyone the run is for, reached or not, as a `where` over `customer`. */
  audience: SQL | undefined;
  /** The guest in scope has no row on this channel from this run (or, for a birthday, this year). */
  notReached: (channel: Channel) => SQL;
  /**
   * Asked every `STOP_CHECK_EVERY` recipients (or the caller's `stopCheckEvery`):
   * may this run still send? False stops the pass. Omit when nothing can revoke
   * it mid-flight.
   */
  stillRunning?: () => Promise<boolean>;
  /**
   * What each recipient is sent: a message citing the offer issued to them, or
   * for an announcement one message for all. Both channels carry it; the
   * recipient's own name and links are `compose`'s to add.
   */
  say: { offer: PlannedOffer; message: (issued: IssuedOffer) => Message } | { message: Message };
  /** Prefix for the per-recipient error log. */
  label: string;
}

export interface FanOutResult extends SendCounts {
  /** Recipients selected. */
  due: number;
  /** Recipients this pass worked, whatever came of them: what its limit counts. */
  worked: number;
  /** The day's SMS spend ran out; those texts stay owed and the run stays open. */
  smsBudgetExhausted: boolean;
  /** Twilio declined on its own limits; the same recovery as the budget. */
  smsThrottled: boolean;
  /** Resend declined on its limits, and the pass stopped: everyone is behind the same one. */
  emailThrottled: boolean;
  /** This call closed the run: nothing left, nothing in flight, compare-and-set won. */
  finished: boolean;
}

/** How often the loop asks `stillRunning`: the most guests reached after a stop. */
const STOP_CHECK_EVERY = 20;

/**
 * The channels of `channels` this deployment can send on. A channel without a
 * provider (every preview has no Twilio) claims nothing: its recipients stay owed.
 */
export function sendableOn(channels: string) {
  return {
    email: sendsEmail(channels) && isEmailConfigured(),
    sms: sendsSms(channels) && isSmsConfigured()
  };
}

/** Recipients the run owes on an `open` channel, oldest signup first. */
function owed(spec: FanOutSpec, open: OpenChannels, limit: number) {
  return db
    .select({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      // As the guest typed it; `deliver` parses it.
      phone: customer.phone,
      unsubscribeToken: customer.unsubscribeToken,
      ...owedColumns(spec.channels, spec.notReached)
    })
    .from(customer)
    .where(and(spec.audience, owedOn(spec.channels, spec.notReached, open)))
    .orderBy(asc(customer.createdAt), asc(customer.id))
    .limit(limit);
}

/**
 * One pass over a run, at most `limit` recipients and until `deadline`. Never
 * throws for a single recipient. `stopCheckEvery` exists for the tests.
 */
export async function fanOutRun(
  spec: FanOutSpec,
  opts: { limit: number; deadline: number; stopCheckEvery?: number }
): Promise<FanOutResult> {
  const result: FanOutResult = {
    ...noSends(),
    due: 0,
    worked: 0,
    smsBudgetExhausted: false,
    smsThrottled: false,
    emailThrottled: false,
    finished: false
  };
  const open = sendableOn(spec.channels);
  const pacer = new Pacer(RUN_GAP_MS);
  const budget = sendBudget(spec.restaurant.id);
  const stopCheckEvery = opts.stopCheckEvery ?? STOP_CHECK_EVERY;
  let sinceStopCheck = 0;

  // A page per state of `open`. Texts closing mid-page (the day's spend, a
  // throttle) sends the rest of the limit back for a page without their debt,
  // so recipients owed only a text cannot hold it against the email behind them.
  pages: while ((open.email || open.sms) && result.worked < opts.limit) {
    const texting = open.sms;
    const want = opts.limit - result.worked;
    const rows = await owed(spec, open, want);
    result.due += rows.length;

    for (const row of rows) {
      if (Date.now() > opts.deadline) {
        result.stopped = true;
        break pages;
      }
      // So "Stop sending" and a pause take effect mid-pass, not at its end.
      if (spec.stillRunning && ++sinceStopCheck > stopCheckEvery) {
        sinceStopCheck = 0;
        if (!(await spec.stillRunning())) {
          result.stopped = true;
          break pages;
        }
      }

      const email = open.email && row.owesEmail;
      let sms = open.sms && row.owesSms;
      // The text's budget is taken before the offer is minted: a refusal on a
      // text-only recipient must leave nothing behind. An undialable number
      // needs none; it is owed a `skipped` row, or the run would never close.
      let held: SmsBudget | null = null;
      if (sms && toE164(row.phone)) {
        if ((await budget.take(row.phone)) === true) {
          held = heldBudget(budget);
        } else {
          result.smsBudgetExhausted = true;
          open.sms = false;
          sms = false;
        }
      }
      if (!email && !sms) continue;
      result.worked++;

      try {
        let issued: IssuedOffer | null = null;
        let said: Message;
        if ('offer' in spec.say) {
          issued = await issueRunOffer(
            {
              restaurantId: spec.restaurant.id,
              customerId: row.id,
              campaignId: spec.campaignId,
              runId: spec.runId
            },
            spec.say.offer
          );
          said = spec.say.message(issued);
        } else {
          said = spec.say.message;
        }
        const composed = compose(said, spec.restaurant, row, spec.origin);
        const ledger = (channel: Channel) =>
          claimLedger({
            channel,
            kind: 'initial',
            restaurantId: spec.restaurant.id,
            customerId: row.id,
            campaignId: spec.campaignId,
            runId: spec.runId,
            offerId: issued?.id ?? null
          });

        if (email) {
          const outcome = await deliver({
            channel: 'email',
            to: row.email,
            render: composed.email,
            ledger: ledger('email'),
            pacer
          });
          countLeg(result, 'email', outcome);
          if (outcome.status === 'unsent') {
            result.emailThrottled = true;
            result.stopped = true;
            break pages;
          }
        }

        if (sms) {
          // The leg owns the held tokens from here, refund included.
          const tokens = held ?? budget;
          held = null;
          const outcome = await deliver({
            channel: 'sms',
            phone: row.phone,
            customerId: row.id,
            budget: tokens,
            render: composed.sms,
            ledger: ledger('sms'),
            pacer
          });
          countLeg(result, 'sms', outcome);
          if (outcome.status === 'unsent') {
            // The emails behind it continue; the throttle is on the SMS API alone.
            result.smsThrottled = true;
            open.sms = false;
          }
        }
      } catch (e) {
        result.errors++;
        logError(`${spec.label}: ${spec.runId}/${row.id} failed`, e);
      } finally {
        // Tokens taken for a text that never got its leg: an email throttle or a throw before it.
        if (held) await held.refund();
      }
    }

    // A short page is the tail; a full one with nothing learned has used the limit.
    if (rows.length < want || open.sms === texting) break;
  }

  // Asked even when the pass stopped early: finishing reads the ledger, not this loop.
  result.finished = await finish(spec);
  return result;
}

/**
 * Closes the run once nobody is owed on any channel and nothing is in flight
 * (another sender may still be mid-list, and a closed run is never resumed),
 * and marks a broadcast sent in the same statement, so no crash can leave one
 * `sending` behind a finished run. The compare-and-set on `status = 'running'`
 * makes exactly one caller the winner. A birthday's campaign is `active`, and
 * the second update leaves it alone.
 */
async function finish(spec: FanOutSpec): Promise<boolean> {
  const nobodyOwed = notExists(
    db
      .select({ one: sql`1` })
      .from(customer)
      .where(and(spec.audience, owedOn(spec.channels, spec.notReached)))
  );
  const inFlight = exists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(and(eq(message.runId, spec.runId), eq(message.status, 'pending')))
  );
  const won = await db.execute<{ n: number }>(sql`
    with run as (
      update ${campaignRun} set "status" = 'done', "finished_at" = now()
      where ${campaignRun}."id" = ${spec.runId} and ${campaignRun}."status" = 'running'
        and ${nobodyOwed} and not ${inFlight}
      returning "campaign_id"
    ), flipped as (
      update ${campaign} set "status" = 'sent', "sent_at" = now()
      from run where ${campaign}."id" = run."campaign_id" and ${campaign}."status" = 'sending'
    )
    select count(*)::int as "n" from run
  `);
  return won.rows[0].n > 0;
}
