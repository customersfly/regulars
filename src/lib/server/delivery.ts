import { sendEmail, type EmailMessage } from './email/resend';
import {
  claimBroadcastMessage,
  claimMessage,
  recordMessage,
  releaseClaim,
  settleMessage,
  type BroadcastClaim,
  type MessageClaim,
  type MessageRecord
} from './ledger';
import { cacheSmsOptOut } from './sending';
import { consumeSendSmsBudget, consumeSignupSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { SMS_ERROR_OPTED_OUT, sendSms, type SmsMessage } from './sms/twilio';

/**
 * One leg: one message, to one guest, on one channel. Every campaign send goes
 * through `deliver`, so what a provider's answer means (an opt-out to cache, a
 * throttle to give back, a failure to keep for the admin) is decided here once.
 *
 * What varies between callers is how the ledger row is held, and that is the
 * seam: a scheduled send claims a row before the provider call, a retry
 * compare-and-sets the failed row it is retrying, and the welcome writes its row
 * afterwards. See docs/decisions.md, "Every send is one leg through `deliver`" and
 * "A retry is the same row".
 */

/** Why a leg ended without sending, having taken its claim. */
export type SkipReason =
  /** Twilio's 21610: the guest replied STOP. The call was billed. */
  | 'opted-out'
  /** The phone on file does not parse to E.164. A retry would not improve it. */
  | 'unusable-number'
  /** The caller's re-check found the send no longer appropriate. */
  | 'ineligible';

/** Why a provider sent nothing, so the guest is still owed the message. */
export type UnsentReason =
  /** The provider declined on our own limits. */
  | 'throttled'
  /** Never reached: no credentials. */
  | 'not-configured';

export type LegOutcome =
  | { status: 'sent'; providerId: string | null }
  /** The provider was called and refused the message on its merits. */
  | { status: 'failed'; error: string }
  | { status: 'skipped'; reason: SkipReason }
  /** `detail` is the provider's own words, when it gave any. */
  | { status: 'unsent'; reason: UnsentReason; detail?: string }
  /** The SMS spend was refused before anything was claimed. */
  | { status: 'no-budget'; reason: SmsRefusal }
  /** Another sender holds this leg. Nothing was done. */
  | { status: 'lost-claim' };

/** Whether a leg reached a provider, which is what pacing and billing care about. */
export function calledProvider(outcome: LegOutcome): boolean {
  switch (outcome.status) {
    case 'sent':
    case 'failed':
      return true;
    case 'skipped':
      return outcome.reason === 'opted-out';
    case 'unsent':
      return outcome.reason === 'throttled';
    default:
      return false;
  }
}

/** The ledger's `error` text for a skip, as the admin reads it. */
export const SKIP_TEXT: Record<SkipReason, string> = {
  'opted-out': `${SMS_ERROR_OPTED_OUT}: recipient opted out`,
  'unusable-number': 'unusable phone number',
  ineligible: 'offer state changed before send'
};

/** The ledger's `error` text for a provider that sent nothing. */
export const UNSENT_TEXT: Record<UnsentReason, string> = {
  throttled: 'Provider rate limit reached; not sent.',
  'not-configured': 'Provider not configured; not sent.'
};

/** A row's `error` is bounded; provider messages are not. */
const bounded = (text: string) => text.slice(0, 200);

/**
 * How one leg's ledger row is held. An adapter instance serves one leg and may
 * keep the row it claimed between the calls.
 */
export interface Ledger {
  /** Takes the right to send to `recipient`. False when another sender holds it. */
  claim(recipient: string): Promise<boolean>;
  /**
   * Writes down what came of the leg. Called once for every outcome except
   * `lost-claim`, including a budget refusal that never reached `claim`.
   */
  settle(recipient: string, outcome: Exclude<LegOutcome, { status: 'lost-claim' }>): Promise<void>;
}

/**
 * Claim-before-send, for anything the cron sends. The claim is the ledger row
 * written `pending`; a provider that sent nothing gives it back, so the guest
 * stays owed and a later pass picks them up.
 */
function claimedLedger(take: (recipient: string) => Promise<string | null>): Ledger {
  let id: string | null = null;
  return {
    async claim(recipient) {
      id = await take(recipient);
      return id !== null;
    },
    async settle(_recipient, outcome) {
      // A budget refusal comes before the claim: there is no row to settle.
      if (id === null) return;
      switch (outcome.status) {
        case 'sent':
          return settleMessage(id, { status: 'sent', providerId: outcome.providerId });
        case 'failed':
          return settleMessage(id, { status: 'failed', error: outcome.error });
        case 'skipped':
          // Settled rather than deleted: an unsettled row is owed again every tick.
          return settleMessage(id, { status: 'skipped', error: SKIP_TEXT[outcome.reason] });
        case 'unsent':
          return releaseClaim(id);
      }
    }
  };
}

/** A follow-up stage about one offer (`message_scheduled_send_uq`). */
export function scheduledLedger(claim: Omit<MessageClaim, 'recipient'>): Ledger {
  return claimedLedger((recipient) => claimMessage({ ...claim, recipient }));
}

/** One recipient of one campaign run (`message_broadcast_claim_uq`). */
export function runLedger(claim: Omit<BroadcastClaim, 'recipient'>): Ledger {
  return claimedLedger((recipient) => claimBroadcastMessage({ ...claim, recipient }));
}

/**
 * Record-after, for the welcome: the guest is waiting on the response, so the
 * send goes first and the row is written with its outcome. There is no "still
 * owed" state to return to, so a provider that declined is written `failed` for
 * the admin, and so is a text the day's budget refused. An opt-out, an unusable
 * number and an abuse refusal write nothing: none of them is a send we owed.
 */
export function recordLedger(record: Omit<MessageRecord, 'recipient' | 'status'>): Ledger {
  const write = (recipient: string, status: 'sent' | 'failed', rest: Partial<MessageRecord>) =>
    recordMessage({ ...record, recipient, status, ...rest });
  return {
    claim: async () => true,
    async settle(recipient, outcome) {
      switch (outcome.status) {
        case 'sent':
          return write(recipient, 'sent', { providerId: outcome.providerId });
        case 'failed':
          return write(recipient, 'failed', { error: outcome.error });
        case 'unsent':
          if (outcome.reason === 'throttled') {
            return write(recipient, 'failed', { error: outcome.detail ?? UNSENT_TEXT.throttled });
          }
          return;
        case 'no-budget':
          if (outcome.reason === 'exhausted') {
            return write(recipient, 'failed', {
              error: 'daily SMS budget exhausted before this text'
            });
          }
          return;
        case 'skipped':
          return;
      }
    }
  };
}

/** Why the SMS spend turned a text down. */
export type SmsRefusal =
  /** The day's spend is gone: a real guest is owed a text. */
  | 'exhausted'
  /** The signup form's per-phone or per-IP cap: someone is hammering it. */
  | 'abuse';

/**
 * The tokens one text spends. Taken before the claim, so a refusal leaves no
 * row behind; given back by `deliver` on every exit that did not bill a call.
 */
export interface SmsBudget {
  take(to: string): Promise<true | SmsRefusal>;
  refund(): Promise<void>;
}

/** The spend ceilings every scheduled and retried text is charged against. */
export function sendBudget(restaurantId: string, opts: { demo?: boolean } = {}): SmsBudget {
  return {
    take: async () => ((await consumeSendSmsBudget(restaurantId, opts)) ? true : 'exhausted'),
    refund: () => refundSendSmsBudget(restaurantId)
  };
}

/** The public signup's chain: the abuse caps, then the same spend ceilings. */
export function signupBudget(
  clientAddress: string,
  restaurantId: string,
  opts: { demo?: boolean } = {}
): SmsBudget {
  return {
    async take(to) {
      const verdict = await consumeSignupSmsBudget(to, clientAddress, restaurantId, opts);
      if (verdict.ok) return true;
      return verdict.reason === 'budget' ? 'exhausted' : 'abuse';
    },
    refund: () => refundSendSmsBudget(restaurantId)
  };
}

/**
 * A budget the caller has already taken, for a sender that must know before it
 * mints anything (a fan-out issues the offer only once the text is affordable).
 * `deliver` still owns the refund.
 */
export function heldBudget(budget: SmsBudget): SmsBudget {
  return { take: async () => true, refund: () => budget.refund() };
}

/** Spaces provider calls: each send may start no sooner than `gapMs` after the last one started. */
export class Pacer {
  private nextSlot = Date.now();
  constructor(private readonly gapMs: number) {}

  /** The earliest the next send may start: what a deadline has to be checked against. */
  readyAt(): number {
    return Math.max(Date.now(), this.nextSlot);
  }

  /** Waits for this send's slot, counting the provider's own latency toward the gap. */
  async wait(): Promise<void> {
    const wait = this.nextSlot - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.nextSlot = Date.now() + this.gapMs;
  }
}

interface LegCommon {
  ledger: Ledger;
  /**
   * Asked after the claim, before the send: a row selected a moment ago can go
   * stale. False settles the leg `skipped`.
   */
  recheck?: () => Promise<boolean>;
  /** Waits for the provider slot, after the claim and the re-check. */
  pacer?: Pacer;
}

export interface EmailLeg extends LegCommon {
  channel: 'email';
  to: string;
  render: () => EmailMessage;
}

export interface SmsLeg extends LegCommon {
  channel: 'sms';
  /** As the guest typed it; parsed to E.164 here, and ledgered as dialled. */
  phone: string;
  /** Whose opt-out a 21610 is. */
  customerId: string;
  budget: SmsBudget;
  render: () => SmsMessage;
}

export type Leg = EmailLeg | SmsLeg;

/**
 * Sends one leg and settles its ledger row. Throws only when the ledger itself
 * cannot be written (a claim we could not take is a send we must not make); a
 * provider failure is an outcome, never a throw.
 */
export async function deliver(leg: Leg): Promise<LegOutcome> {
  return leg.channel === 'email' ? deliverEmail(leg) : deliverSms(leg);
}

async function deliverEmail(leg: EmailLeg): Promise<LegOutcome> {
  if (!(await leg.ledger.claim(leg.to))) return { status: 'lost-claim' };
  return sendClaimed(leg, leg.to, async () => {
    const sent = await sendEmail(leg.to, leg.render());
    if (sent.ok) return { status: 'sent', providerId: sent.id ?? null };
    if (sent.skipped) return { status: 'unsent', reason: 'not-configured' };
    const error = bounded(sent.error ?? 'send failed');
    if (sent.rateLimited) return { status: 'unsent', reason: 'throttled', detail: error };
    return { status: 'failed', error };
  });
}

async function deliverSms(leg: SmsLeg): Promise<LegOutcome> {
  const to = toE164(leg.phone);
  if (!to) {
    // Claimed and settled, not left alone: an unsettled leg is owed again on
    // every pass. Ledgered under the number as typed, since there is no other.
    if (!(await leg.ledger.claim(leg.phone))) return { status: 'lost-claim' };
    const outcome = { status: 'skipped', reason: 'unusable-number' } as const;
    await leg.ledger.settle(leg.phone, outcome);
    return outcome;
  }

  const taken = await leg.budget.take(to);
  if (taken !== true) {
    const outcome = { status: 'no-budget', reason: taken } as const;
    await leg.ledger.settle(to, outcome);
    return outcome;
  }

  // `held` means the tokens are still refundable: only a billed call spends
  // them, and the `finally` is the one refund point for every other exit.
  let held = true;
  try {
    if (!(await leg.ledger.claim(to))) return { status: 'lost-claim' };
    return await sendClaimed(leg, to, async () => {
      const texted = await sendSms(to, leg.render());
      if (texted.ok) {
        held = false;
        return { status: 'sent', providerId: texted.sid };
      }
      if (texted.skipped) return { status: 'unsent', reason: 'not-configured' };
      const error = bounded(texted.code ? `${texted.code}: ${texted.error}` : texted.error);
      if (texted.rateLimited) return { status: 'unsent', reason: 'throttled', detail: error };
      held = false;
      if (texted.code === SMS_ERROR_OPTED_OUT) {
        // A STOP we did not know about. Cached, and skipped rather than failed,
        // so it never reaches the retry worklist.
        await cacheSmsOptOut(leg.customerId);
        return { status: 'skipped', reason: 'opted-out' };
      }
      return { status: 'failed', error };
    });
  } finally {
    if (held) await leg.budget.refund();
  }
}

/** The claimed half of a leg: re-check, pace, call, settle. */
async function sendClaimed(
  leg: LegCommon,
  recipient: string,
  call: () => Promise<Exclude<LegOutcome, { status: 'lost-claim' | 'no-budget' }>>
): Promise<LegOutcome> {
  if (leg.recheck && !(await leg.recheck())) {
    const outcome = { status: 'skipped', reason: 'ineligible' } as const;
    await leg.ledger.settle(recipient, outcome);
    return outcome;
  }
  await leg.pacer?.wait();
  const outcome = await call();
  await leg.ledger.settle(recipient, outcome);
  return outcome;
}
