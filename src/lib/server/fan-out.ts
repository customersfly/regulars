import { and, eq, isNull } from 'drizzle-orm';
import { db } from './db';
import { campaignRun, customer, message, offer } from './db/schema';
import { retireSkippedOnlyOffers } from './broadcasts';
import { sendEmail, type EmailMessage } from './email/resend';
import { claimBroadcastMessage, releaseClaim, settleMessage } from './offers';
import { generateOfferCode, generateOfferToken } from './codes';
import { cacheSmsOptOut, emailEligibleRow, smsEligibleRow } from './sending';
import { consumeSendSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms, type SmsMessage } from './sms/twilio';
import { uniqueViolationConstraint } from './validation';

/**
 * Sending one run's worth of mail, for any campaign that fans out.
 *
 * This exists because it was written twice. The broadcast drain had it first;
 * the birthday automation grew its own copy beside it and reproduced, in order,
 * every failure the drain had already solved — a run that could not resume, a
 * rate-limited claim settled `failed`, an unbounded batch, a run closed while
 * another tick was still sending it, and a resumed run that started over. The
 * shape below is the drain's, and the second caller now inherits it rather than
 * rediscovering it.
 *
 * What stays outside: **which** run to work on. That is genuinely different —
 * a broadcast is a campaign somebody set to `sending`, a birthday is a date in
 * a restaurant's own timezone — so each caller selects and claims its own run
 * and hands the id in.
 *
 * It fans out on **both channels**. The seams assumed one email per recipient
 * until SMS went past the demo (decisions.md §23), and the temptation then was
 * a second engine for texts — which is precisely how the birthday job earned
 * §18 in the first place. Instead a caller supplies a builder per channel, and
 * the presence of a builder *is* that channel being on: `email` and `sms` are
 * both optional, one of them is required, and the caller derives which from its
 * campaign's `channels`. Everything the run lifecycle owns — the claim, the
 * pacing, the refund, closing only when the ledger is drained — is unchanged
 * and now spans two channels rather than being written twice.
 */

export interface IssuedOffer {
  id: string;
  code: string;
  token: string;
  /** Snapshot of the campaign's ordering-site promo code, when it has one. */
  promoCode: string | null;
  expiresAt: Date;
}

/**
 * Everyone a fan-out needs to know about a recipient.
 *
 * The eligibility columns come with the row rather than being re-queried per
 * channel: the caller's `due` query already filtered on them, and this is the
 * engine's own re-check against a row that may have gone stale between the
 * select and the send. Same rule for both channels, opposite defaults — email
 * is opt-out, SMS is opt-in (`canSms`).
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

/**
 * The columns a `due` query owes the engine, ready to spread into a select.
 *
 * Shared so the two callers cannot drift from each other or from
 * `FanOutRecipient`: adding a channel means adding its columns here once, and
 * every caller's query grows them without being visited.
 */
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
  description: string;
  /** The campaign's ordering-site promo code, snapshotted onto each offer. */
  promoCode: string | null;
  expiresAt: Date;
}

/**
 * A run's send, described.
 *
 * `Offer` is the parameter that makes the impossible case unrepresentable. A
 * run either carries an offer or it does not — that is decided once, from the
 * campaign, not per recipient — so `offer` is a **value**, and `email` is handed
 * exactly what that value implies: a real `IssuedOffer` when one was planned,
 * `null` when none was.
 *
 * It was a callback returning `PlannedOffer | null` first, which forced every
 * caller's `email` to accept `IssuedOffer | null` and branch on a null half of
 * them could never see. The birthday spec papered over that with `!`, which
 * would have put the string "undefined" in a guest's offer code had the
 * invariant ever slipped. Neither caller used the `recipient` argument, which
 * was the clue that the decision was at the wrong level all along.
 */
export interface FanOutSpec<Offer extends PlannedOffer | null = PlannedOffer | null> {
  runId: string;
  campaignId: string;
  restaurantId: string;
  codePrefix: string;
  /**
   * Recipients this run has **not** reached, oldest first, at most `limit`.
   *
   * Must exclude anyone already holding a message row for this run, or the run
   * restarts from the top every tick — wasted work that grows with what is
   * already done, and, because `offer_customer_active_uq` is partial on
   * `redeemed_at is null`, a second live offer for anyone who redeemed in
   * between.
   */
  due(limit: number): Promise<FanOutRecipient[]>;
  /**
   * What this run issues each recipient, or null for a send carrying none.
   *
   * Computed once, so every offer in a run shares an expiry. A batch that
   * spans local midnight would otherwise hand two guests different dates for
   * the same send.
   */
  offer: Offer;
  /**
   * The email, given the offer this run issued to this recipient.
   *
   * Optional, and its presence is what turns the channel on — a run with no
   * `email` builder writes no email claims and mails nobody. At least one of
   * `email` and `sms` must be supplied; a spec with neither is a run that can
   * never drain, so the engine throws rather than looping on it.
   */
  email?(
    recipient: FanOutRecipient,
    issued: Offer extends null ? null : IssuedOffer
  ): EmailMessage;
  /**
   * The text, on the same terms as `email`.
   *
   * Both channels cite the **same** offer — it is issued once per recipient,
   * before either send — so a guest on 'both' gets one code delivered twice
   * rather than two codes to redeem.
   */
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
   * Recipients this pass actually worked, whatever came of them — the cost.
   *
   * Not the same as `sent + failed`. A send that throws, or a claim another
   * sender took first, still spends an offer insert, a claim insert and a
   * provider call. A caller budgeting by outcome rather than by work would let
   * a batch of failures run without ever touching its ceiling.
   *
   * Counted per **recipient**, not per message: a recipient on both channels is
   * one recipient's worth of the batch's limit, and costs roughly twice the
   * subrequests — which is why the caller sizes its batch from its channels
   * rather than from this number.
   */
  attempted: number;
  /** Emails. Kept unqualified because every existing caller reads it. */
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /**
   * Texts not attempted because the day's SMS spend was gone.
   *
   * Distinct from `failed`: nothing was claimed and nothing was sent, so these
   * recipients are still owed their text and the run stays open for them. It is
   * reported so a caller can say "resuming tomorrow" rather than looking stuck.
   */
  smsBudgetExhausted: boolean;
  /**
   * Twilio declined a send on its own request limits mid-pass.
   *
   * The same recovery as `smsBudgetExhausted` — claim released, budget
   * refunded, SMS skipped for the rest of the pass, recipients still owed —
   * but reported apart from it, because "we spent the day's texts" and "the
   * provider is throttling us" call for different responses from whoever reads
   * the summary.
   */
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
 * This recipient's offer window closed before the send — minting would stamp a
 * code dead on arrival, and the only adoptable row is already dead.
 *
 * Terminal by design. The engine settles the recipient `failed` rather than
 * counting an error, because an error writes no ledger row, a recipient with
 * no row stays due, and a run with a permanently-due recipient never closes —
 * it would sit in `sending` erroring once a minute until someone noticed.
 */
export class OfferWindowClosed extends Error {
  constructor(
    /** The dead orphan, when one exists — the failed row cites it. */
    readonly offerId: string | null = null
  ) {
    super('offer window closed before send');
  }
}

/**
 * This recipient's offer for this run, creating it if it isn't there.
 *
 * Runs *before* the claim on purpose. A crash between the two leaves an offer
 * nobody was told about, which the next tick adopts because the recipient still
 * has no message row — whereas claiming first would leave a stuck `pending` and
 * a guest who never gets their mail. The adopt path also covers two senders
 * racing on the same recipient.
 *
 * That recovery is only as good as the caller's `due` query: it depends on a
 * recipient holding one of *this run's* offers still being selectable. The
 * birthday job excludes no offer holders at all; the broadcast drain, which
 * does exclude them, exempts its own run (`audienceWhere`'s `exemptRunId`).
 * A caller that skips both strands its rate-limited recipients silently.
 *
 * The adopt is scoped to this run and **never hands out a dead code**, minted
 * or adopted. A window can genuinely close mid-run — a fixed `offerEndsAt`
 * passes while a rate limit or a pause holds the batch — and a recipient on
 * the wrong side of it has no good outcome left: the dead orphan blocks every
 * re-mint, because `offer_customer_active_uq` cannot see expiry, and a fresh
 * mint would be stamped just as dead. That is `OfferWindowClosed`, and it is
 * the one failure here the engine settles rather than counts.
 */
export async function ensureOffer(args: {
  restaurantId: string;
  customerId: string;
  campaignId: string;
  runId: string;
  description: string;
  promoCode: string | null;
  expiresAt: Date;
  codePrefix: string;
}): Promise<IssuedOffer> {
  // Returns everything the email needs, so the per-recipient path stays at one
  // query here. Re-reading the row for its code or token would put a batch over
  // the subrequest budget its size is derived from.
  const columns = {
    id: offer.id,
    code: offer.code,
    token: offer.token,
    promoCode: offer.promoCode,
    expiresAt: offer.expiresAt
  };

  // A window that has already closed fails the recipient outright rather than
  // minting a code that is dead on arrival.
  if (args.expiresAt <= new Date()) throw new OfferWindowClosed();

  for (let attempt = 1; ; attempt++) {
    try {
      const [created] = await db
        .insert(offer)
        .values({
          token: generateOfferToken(),
          restaurantId: args.restaurantId,
          customerId: args.customerId,
          campaignId: args.campaignId,
          runId: args.runId,
          code: generateOfferCode(args.codePrefix),
          description: args.description,
          promoCode: args.promoCode,
          expiresAt: args.expiresAt
        })
        .returning(columns);
      return created;
    } catch (e) {
      const constraint = uniqueViolationConstraint(e);
      if (constraint === null) throw e;
      if (constraint.includes('offer_customer_active')) {
        const [existing] = await db
          .select(columns)
          .from(offer)
          .where(
            and(
              eq(offer.customerId, args.customerId),
              eq(offer.runId, args.runId),
              isNull(offer.redeemedAt)
            )
          )
          .limit(1);
        if (existing) {
          if (existing.expiresAt > new Date()) return existing;
          // Died between the mint and this retry, and nothing can replace it:
          // the constraint holds the seat without knowing the code is dead.
          throw new OfferWindowClosed(existing.id);
        }
        // Redeemed in the gap between the insert and this read — the seat is
        // free again. This throw costs one counted error; the next tick's
        // insert goes through cleanly.
        throw e;
      }
      // A code or token collision — vanishingly rare, retry with fresh values.
      if (attempt >= 3) throw e;
    }
  }
}

/**
 * Closes the run, but only once there is nothing due **and** nothing in flight.
 *
 * Both halves are load-bearing. Two senders can work the same run — a cron that
 * fires twice, a manual trigger — and the one that finds every recipient
 * already claimed must not declare the run finished while the other is still
 * mid-list; if that one then died, its unreached recipients would never be
 * picked up, because a closed run is never resumed.
 *
 * The CAS on `status = 'running'` makes exactly one caller the winner, so a
 * caller acting on `finished` acts once.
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
  if (won.length === 0) return false;

  // The close is what proves no more sends are coming, which is the moment an
  // offer cited only by `skipped` rows becomes permanently undelivered — a
  // skipped row is exactly what let the run drain without delivering. Expire
  // those now, or their guests sit behind the live-offer anti-join holding a
  // code they were never told about. Winner-only, so it runs once per run;
  // failed rows are deliberately spared — they stay retryable (§12). A
  // cleanup failure must not un-finish a run that genuinely finished: the
  // offers then simply lapse on their own schedule, which was the status quo.
  if (spec.offer) {
    try {
      await retireSkippedOnlyOffers(spec.runId);
    } catch (e) {
      console.error(
        `${spec.label}: retiring skipped-only offers for ${spec.runId} failed: ${e instanceof Error ? e.message : e}`
      );
    }
  }
  return true;
}

/**
 * One pass over a run: issue, claim, pace, send, settle — then close the run if
 * it is genuinely done.
 *
 * Never throws for a single recipient. One address that blows up must not cost
 * the rest of the batch theirs.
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
    // A run with no channel would claim nothing, send nothing, and stay due
    // forever — the failure `OfferWindowClosed` exists to prevent, arrived at by
    // a different road. Loud, because the caller built this spec from a
    // `channels` value it did not understand.
    throw new Error(`${spec.label}: a fan-out needs at least one channel builder`);
  }

  // Asked once for the whole pass rather than per recipient. An environment with
  // no Twilio secrets — every preview deployment — must not claim SMS rows it
  // cannot settle, and must not spend the day's budget proving it: the
  // recipients simply stay due, and resume if the secrets ever appear.
  const canText = Boolean(spec.sms) && isSmsConfigured();

  const rows = await spec.due(opts.limit);
  result.due = rows.length;

  // Earliest the next send may *start*, so the provider's own latency counts
  // toward the interval. A flat sleep after each send would add to it instead:
  // a Resend round trip is ~265ms on its own, so sequential awaits already pace
  // near 4/s and the sleep would only make a batch slower without making it
  // safer. Measuring from the start holds the ceiling at 1000/gapMs per second
  // however fast or slow the provider happens to be.
  let nextSlot = Date.now();
  let sinceStopCheck = 0;

  for (const row of rows) {
    if (Date.now() > opts.deadline) {
      result.stopped = true;
      break;
    }

    // Cheap enough at this interval to be worth it: without it, "Stop sending"
    // and pausing a restaurant would only take effect at the end of a batch
    // that can still have a hundred recipients left in it.
    if (spec.stillRunning && ++sinceStopCheck > (opts.stopCheckEvery ?? 20)) {
      sinceStopCheck = 0;
      if (!(await spec.stillRunning())) {
        result.stopped = true;
        break;
      }
    }

    // Which channels this recipient is reachable on, re-checked against the row
    // the batch actually selected. The `due` query filtered on these already;
    // rows go stale between a select and a send, and the cheap re-read is what
    // stops an unsubscribe landing mid-batch from being ignored. The predicates
    // are `canEmail`/`canSms` minus the pause, which is `stillRunning`'s job.
    const wantsEmail = Boolean(spec.email) && emailEligibleRow(row);
    const wantsSms =
      canText && !result.smsBudgetExhausted && !result.smsRateLimited && smsEligibleRow(row);

    // Parsed before the budget so a number that can never be dialled cannot
    // consume it — that recipient's outcome is a `skipped` row, not a send.
    const smsTo = wantsSms ? toE164(row.phone) : null;

    // The text's budget, consumed before the offer is minted. Order is the
    // point: a refusal on a recipient whose only channel is the text must
    // leave *nothing* behind — a mint first would create a live offer cited by
    // no message row, which blocks the guest from other offer drops via the
    // live-offer anti-join, is retired only by a cancel, and on a date-keyed
    // birthday run can be closed out at midnight without ever being delivered.
    // A refused recipient stays due (no row was written) and the pass-local
    // flag stops the remaining recipients re-asking.
    //
    // From here to the end of the iteration, `smsBudgetHeld` means "these
    // tokens are still refundable". The SMS leg flips it to false at the one
    // moment the tokens are genuinely spent — a Twilio call that was billed —
    // and the `finally` below is the single refund point for every other way
    // out of the iteration: the email leg's rate-limit break, an
    // OfferWindowClosed continue, a lost claim, a throw. Refunding at each
    // exit individually is how two of those exits shipped without one.
    let smsBudgetHeld = false;
    if (wantsSms && smsTo) {
      smsBudgetHeld = await consumeSendSmsBudget(spec.restaurantId);
      if (!smsBudgetHeld) result.smsBudgetExhausted = true;
    }

    // What the SMS leg below still owes this recipient: a real send when the
    // budget is held, or the `skipped` row an undialable number is owed
    // regardless — without which the recipient would be due again every tick
    // and the run would never close.
    const smsLegOpen = wantsSms && (smsBudgetHeld || !smsTo);

    // No open channel, no work — and, critically, no offer.
    if (!wantsEmail && !smsLegOpen) continue;

    // Past the guards, so this recipient is going to cost work whatever
    // happens to them.
    result.attempted++;

    try {
      let issued: IssuedOffer | null = null;
      if (spec.offer) {
        try {
          issued = await ensureOffer({
            restaurantId: spec.restaurantId,
            customerId: row.id,
            campaignId: spec.campaignId,
            runId: spec.runId,
            description: spec.offer.description,
            promoCode: spec.offer.promoCode,
            expiresAt: spec.offer.expiresAt,
            codePrefix: spec.codePrefix
          });
        } catch (e) {
          if (!(e instanceof OfferWindowClosed)) throw e;
          // Settled `failed`, not counted as an error: the failed row is what
          // lets the run drain and what puts this guest on the admin retry
          // worklist, where the dead offer greys the button. An error writes
          // nothing, and a recipient with no row is due again next tick,
          // forever. On every channel the recipient was owed, for that same
          // reason — a channel left without a row keeps the run open.
          if (wantsEmail) {
            const claimId = await claimBroadcastMessage({
              channel: 'email',
              kind: 'initial',
              recipient: row.email,
              restaurantId: spec.restaurantId,
              customerId: row.id,
              campaignId: spec.campaignId,
              runId: spec.runId,
              offerId: e.offerId
            });
            if (claimId) {
              await settleMessage(claimId, {
                status: 'failed',
                providerId: null,
                error: e.message
              });
              result.failed++;
            }
          }
          if (smsLegOpen) {
            const claimId = await claimBroadcastMessage({
              channel: 'sms',
              kind: 'initial',
              recipient: smsTo ?? row.phone,
              restaurantId: spec.restaurantId,
              customerId: row.id,
              campaignId: spec.campaignId,
              runId: spec.runId,
              offerId: e.offerId
            });
            if (claimId) {
              await settleMessage(claimId, {
                status: 'failed',
                providerId: null,
                error: e.message
              });
              result.failedSms++;
            }
          }
          // The window closed before anything could send; the tokens the text
          // held are still refundable, and the `finally` returns them.
          continue;
        }
      }

      // The one cast in the file, and it is the engine's to carry: `issued`
      // is non-null exactly when `spec.offer` is, which the caller's own type
      // states precisely — but inside this generic that correlation is not
      // something TypeScript can re-derive. Both builders take the same
      // argument, so both channels below share this one line.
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
            // Nothing went out, so give the claim back and stop: the whole batch
            // is behind the same limit, and settling these `failed` would drop
            // them from the run for good.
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
          // A number we cannot dial. Claimed and settled `skipped` rather than
          // skipped outright: a recipient with no row for this channel is due
          // again every tick, so the run would never close. Not `failed`,
          // because there is nothing an admin could usefully retry — the number
          // predates the signup form's E.164 validation and will not improve.
          // No budget was consumed for it: the parse ran first.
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
          // The budget was consumed before the offer was minted (see the top
          // of the loop), so an open leg here holds a token and owes a send.
          const claimId = await claimBroadcastMessage({
            channel: 'sms',
            kind: 'initial',
            // E.164 as dialled, not the string the guest typed: this is the
            // value Twilio's console shows, and the ledger has to match it.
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
              // Twilio declined on its own limits: nothing went out and nothing
              // was billed. The email leg's rule applies verbatim — settling
              // this `failed` would drop the guest from the run for good over a
              // transient condition, so the claim goes back, the tokens stay
              // refundable, and the rest of the pass skips its texts. Unlike
              // the email 429 the batch itself continues: the throttle is on
              // the SMS API, and the emails behind it are not.
              await releaseClaim(claimId);
              result.smsRateLimited = true;
            } else if (texted.code === SMS_ERROR_OPTED_OUT) {
              // Twilio telling us the guest replied STOP — an opt-out we did not
              // know about, not a delivery failure. The call happened, so the
              // tokens are spent. Cached so later sends skip the call, and
              // settled `skipped` rather than `failed` so it never appears on
              // the admin retry worklist: a one-click re-send of a message to
              // somebody who opted out is a compliance bug, not a convenience.
              // The signup path writes no row at all for this; here the claim
              // already exists, so `skipped` is the closest the claim-first
              // shape can get, and its existence is what stops the run
              // re-selecting them.
              smsBudgetHeld = false;
              await cacheSmsOptOut(row.id);
              await settleMessage(claimId, {
                status: 'skipped',
                error: `${SMS_ERROR_OPTED_OUT}: recipient opted out`
              });
            } else if (texted.skipped) {
              // Configuration vanished mid-run: Twilio was never reached, so
              // the tokens stay refundable. Settle the claim so the run can
              // close rather than sitting on a pending row until the stale
              // sweep.
              await settleMessage(claimId, { status: 'skipped', error: 'sms not configured' });
            } else {
              // A genuine provider failure: the call happened, the tokens are
              // spent.
              smsBudgetHeld = false;
              await settleMessage(claimId, {
                status: 'failed',
                error: (texted.code ? `${texted.code}: ${texted.error}` : texted.error).slice(0, 200)
              });
              result.failedSms++;
            }
          }
          // A null claim — another sender reached them first — leaves the
          // tokens refundable, and the `finally` returns them.
        }
      }
    } catch (e) {
      result.errors++;
      console.error(
        `${spec.label}: ${spec.runId}/${row.id} failed: ${e instanceof Error ? e.message : e}`
      );
    } finally {
      // The one refund point. Every exit from this iteration that did not
      // spend the tokens on a billed Twilio call passes through here: the
      // email leg's rate-limit `break`, an OfferWindowClosed `continue`, a
      // claim lost to a concurrent sender, a config skip, a throw the catch
      // above absorbed. Two of those exits shipped without their inline
      // refund; a single point cannot be skipped by the next new exit.
      if (smsBudgetHeld) await refundSendSmsBudget(spec.restaurantId);
    }
  }

  // Asked even when the batch stopped early: `finishIfDrained` reads the ledger
  // rather than trusting this loop, so it answers no on its own whenever work
  // is left. Skipping it here would only add a second, weaker guard.
  result.finished = await finishIfDrained(spec as FanOutSpec<PlannedOffer | null>);
  return result;
}
