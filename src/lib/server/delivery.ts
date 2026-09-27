import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from './db';
import { customer, message } from './db/schema';
import { sendEmail, type EmailMessage } from './email/resend';
import { consumeRateLimit, refundRateLimit } from './rate-limit';
import { toE164 } from './sms/phone';
import { SMS_ERROR_OPTED_OUT, sendSms, type SmsMessage } from './sms/twilio';
import { logError } from './log';

/**
 * One message to one guest on one channel: the SMS spend, the ledger claim,
 * the provider call and the settled row. Every campaign send goes through
 * `deliver`, so what a provider's answer means is decided here once; only how
 * the row is held varies (`claimLedger`, `retryLedger`, `recordLedger`). This
 * is the only module that writes a send's `message` row.
 * See docs/decisions.md, "Every send is one leg through `deliver`".
 */

/** One row per channel, so a guest reached on both holds two. */
export type Channel = 'email' | 'sms';

/** The stages the hourly sequence sends about an offer. Each is one row per offer per channel. */
export type ScheduledKind = 'reminder' | 'review-request' | 'referral-invite';

/** Which message in the campaign's sequence; see `message.kind`. */
export type MessageKind = 'initial' | ScheduledKind;

/** Why a leg ended without sending, having taken its claim. */
type SkipReason =
  /** Twilio's 21610: the guest replied STOP. The call was billed. */
  | 'opted-out'
  /** The phone on file does not parse to E.164. A retry would not improve it. */
  | 'unusable-number'
  /** The caller's re-check found the send no longer appropriate. */
  | 'ineligible';

/** Why a provider sent nothing, so the guest is still owed the message. */
type UnsentReason =
  /** The provider declined on our own limits. */
  | 'throttled'
  /** Never reached: no credentials. */
  | 'not-configured';

/** Which SMS cap turned a text down: they mean opposite things, and demand opposite records. */
export type SmsRefusal =
  /** The day's spend is gone: a real guest is owed a text. */
  | 'exhausted'
  /** The signup form's per-phone or per-IP cap: someone is hammering it. No record. */
  | 'abuse';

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

type Settled = Exclude<LegOutcome, { status: 'lost-claim' }>;

/** The ledger's `error` text for a skip, as the admin reads it. */
const SKIP_TEXT: Record<SkipReason, string> = {
  'opted-out': `${SMS_ERROR_OPTED_OUT}: recipient opted out`,
  'unusable-number': 'unusable phone number',
  ineligible: 'offer state changed before send'
};

/** The ledger's `error` text for a provider that sent nothing. */
const UNSENT_TEXT: Record<UnsentReason, string> = {
  throttled: 'Provider rate limit reached; not sent.',
  'not-configured': 'Provider not configured; not sent.'
};

/** A row's `error` is bounded; provider messages are not. */
const bounded = (text: string) => text.slice(0, 200);

/** What a job's legs came to, by channel. */
export interface SendCounts {
  /** Emails. */
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /** Recipients abandoned because something threw. The rest of the job continues. */
  errors: number;
  /** The job ended with work left: its clock, its limit, or a provider's. */
  stopped: boolean;
}

export const noSends = (): SendCounts => ({
  sent: 0,
  failed: 0,
  sentSms: 0,
  failedSms: 0,
  errors: 0,
  stopped: false
});

/** Counts one leg that went out, or failed on its merits. */
export function countLeg(counts: SendCounts, channel: Channel, outcome: LegOutcome): void {
  if (outcome.status === 'sent') {
    if (channel === 'email') counts.sent++;
    else counts.sentSms++;
  } else if (outcome.status === 'failed') {
    if (channel === 'email') counts.failed++;
    else counts.failedSms++;
  }
}

/** Adds `part` into `total`. */
export function addSends(total: SendCounts, part: SendCounts): void {
  total.sent += part.sent;
  total.failed += part.failed;
  total.sentSms += part.sentSms;
  total.failedSms += part.failedSms;
  total.errors += part.errors;
  total.stopped ||= part.stopped;
}

// ---------------------------------------------------------------------------
// The ledger: one row per campaign send, per channel.

/** Whose row a leg writes. A run's recipient carries `runId`; a follow-up stage, `offerId`. */
export interface LedgerRow {
  channel: Channel;
  kind: MessageKind;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  /** Null for an announcement broadcast, which carries no offer. */
  offerId?: string | null;
  runId?: string | null;
}

/** How one leg's row is held. An instance serves one leg and keeps the row it claimed. */
interface Ledger {
  /** Takes the right to send to `recipient`. False when another sender holds it. */
  claim(recipient: string): Promise<boolean>;
  /** Writes down what came of the leg: every outcome but a lost claim, a budget refusal included. */
  settle(recipient: string, outcome: Settled): Promise<void>;
}

/** Settles a claimed row. Never throws: a stuck `pending` row is the safer failure, and the sweep settles it. */
async function settleRow(id: string, values: Partial<typeof message.$inferInsert>): Promise<void> {
  try {
    await db.update(message).set(values).where(eq(message.id, id));
  } catch (e) {
    logError(`message: could not settle ${id}`, e);
  }
}

/**
 * Claim before send, for everything the cron sends. The claim is the row
 * written `pending`, and `message_scheduled_send_uq` (a stage about one offer)
 * or `message_broadcast_claim_uq` (a run's recipient) refuses a second. Any row
 * blocks, a failed one included: re-sending a failure is the admin's call. A
 * provider that sent nothing gives the claim back, so the guest stays owed.
 */
export function claimLedger(row: LedgerRow): Ledger {
  let id: string | null = null;
  return {
    async claim(recipient) {
      // Throws on a database error: a claim we could not write is a send we must not make.
      const [claimed] = await db
        .insert(message)
        .values({ ...row, recipient, status: 'pending' })
        .onConflictDoNothing()
        .returning({ id: message.id });
      id = claimed?.id ?? null;
      return id !== null;
    },
    async settle(_recipient, outcome) {
      // A budget refusal comes before the claim: there is no row to settle.
      if (id === null) return;
      switch (outcome.status) {
        case 'sent':
          return settleRow(id, {
            status: 'sent',
            providerId: outcome.providerId,
            sentAt: new Date()
          });
        case 'failed':
          return settleRow(id, { status: 'failed', error: outcome.error });
        case 'skipped':
          // Settled rather than deleted: an unsettled row is owed again every tick.
          return settleRow(id, { status: 'skipped', error: SKIP_TEXT[outcome.reason] });
        case 'unsent':
          try {
            await db.delete(message).where(eq(message.id, id));
          } catch (e) {
            // Leaves a `pending` row the stale sweep settles as failed.
            logError(`message: could not release claim ${id}`, e);
          }
          return;
      }
    }
  };
}

/**
 * Record-after, for the welcome: the guest is waiting on the response, so the
 * send goes first and the row is written with its outcome. There is no owed
 * state to return to, so a provider that declined is written `failed` for the
 * admin, and so is a text the day's budget refused. An opt-out, an unusable
 * number and an abuse refusal write nothing: none of them is a send we owed.
 * Never throws: a message that went out is a fact whether or not we wrote it down.
 */
export function recordLedger(row: LedgerRow): Ledger {
  const write = async (
    recipient: string,
    values: { status: 'sent' | 'failed'; providerId?: string | null; error?: string; sentAt?: Date }
  ) => {
    try {
      await db.insert(message).values({ ...row, recipient, ...values });
    } catch (e) {
      logError(`message: could not record ${row.channel} ${row.kind}`, e);
    }
  };
  const failed = (error: string) => ({ status: 'failed' as const, error });
  return {
    claim: async () => true,
    async settle(recipient, outcome) {
      switch (outcome.status) {
        case 'sent':
          return write(recipient, {
            status: 'sent',
            providerId: outcome.providerId,
            sentAt: new Date()
          });
        case 'failed':
          return write(recipient, failed(outcome.error));
        case 'unsent':
          if (outcome.reason === 'throttled') {
            return write(recipient, failed(outcome.detail ?? UNSENT_TEXT.throttled));
          }
          return;
        case 'no-budget':
          if (outcome.reason === 'exhausted') {
            return write(recipient, failed('daily SMS budget exhausted before this text'));
          }
          return;
      }
    }
  };
}

/**
 * The admin retry: the claim is a compare-and-set bumping `attempts` on the
 * failed row itself, under `guards` (the caller's re-assertion of whatever
 * could have changed since it read the row). The row stays `failed` while the
 * provider is called, so neither the stale sweep nor a run's completion check
 * sees it. See docs/decisions.md, "A retry is the same row".
 */
export function retryLedger(messageId: string, guards: SQL | undefined): Ledger {
  const write = async (values: Partial<typeof message.$inferInsert>) => {
    await db.update(message).set(values).where(eq(message.id, messageId));
  };
  return {
    async claim() {
      const [claimed] = await db
        .update(message)
        .set({ attempts: sql`${message.attempts} + 1` })
        .where(and(eq(message.id, messageId), eq(message.status, 'failed'), guards))
        .returning({ id: message.id });
      return Boolean(claimed);
    },
    async settle(recipient, outcome) {
      switch (outcome.status) {
        case 'sent':
          return write({
            status: 'sent',
            sentAt: new Date(),
            // The webhook's only lookup key: keeping the old one lets a late
            // bounce for the previous send flip this row back to `failed`.
            providerId: outcome.providerId,
            error: null,
            // The webhook guards these with `is null`; stale timestamps would
            // discard this attempt's delivery and click events.
            deliveredAt: null,
            clickedAt: null,
            recipient
          });
        case 'failed':
          return write({ error: outcome.error, recipient });
        case 'skipped':
          // A STOP since the original send, in practice. Left `failed`, the row
          // would invite another billed call to a blocked number.
          return write({ status: 'skipped', error: SKIP_TEXT[outcome.reason], recipient });
        case 'unsent':
          // The row never left `failed`, but its error must stop describing the original failure.
          return write({ error: UNSENT_TEXT[outcome.reason] });
      }
    }
  };
}

// ---------------------------------------------------------------------------
// The SMS spend. The admin retry cap (`retry:{channel}:{restaurantId}`) is not
// here: it bounds clicks, and a retried text still spends from these.

/** Abuse caps, not spend: consumed on the public signup path alone. */
const SIGNUP_PER_PHONE_PER_HOUR = 3;
const SIGNUP_PER_IP_PER_HOUR = 5;

/**
 * The spend ceilings, charged by every path that texts. Per restaurant first so
 * one broadcast cannot starve the others; the global is the blast radius. The
 * demo's public form keeps its far tighter cap.
 */
const RESTAURANT_PER_DAY = 500;
const DEMO_RESTAURANT_PER_DAY = 100;
const GLOBAL_PER_DAY = 1500;

const HOUR = 3600;
const DAY = 86_400;

/**
 * The tokens one text spends. Taken before the claim, so a refusal leaves no
 * row behind; given back by `deliver` on every exit that did not bill a call.
 */
export interface SmsBudget {
  take(to: string): Promise<true | SmsRefusal>;
  refund(): Promise<void>;
}

/** Both ceilings. The restaurant's is refunded when the global refuses, or it loses a day it never spent. */
async function takeSpend(restaurantId: string, demo = false): Promise<boolean> {
  const cap = demo ? DEMO_RESTAURANT_PER_DAY : RESTAURANT_PER_DAY;
  if (!(await consumeRateLimit(`sms:rest:${restaurantId}`, cap, DAY))) return false;
  if (!(await consumeRateLimit('sms:global', GLOBAL_PER_DAY, DAY))) {
    await refundRateLimit(`sms:rest:${restaurantId}`);
    return false;
  }
  return true;
}

/** Gives both tokens back after a take that led to no Twilio call. A billed failure is never refunded. */
async function refundSpend(restaurantId: string): Promise<void> {
  await refundRateLimit(`sms:rest:${restaurantId}`);
  await refundRateLimit('sms:global');
}

/** The spend ceilings every scheduled and retried text is charged against. */
export function sendBudget(restaurantId: string, opts: { demo?: boolean } = {}): SmsBudget {
  return {
    take: async () => ((await takeSpend(restaurantId, opts.demo)) ? true : 'exhausted'),
    refund: () => refundSpend(restaurantId)
  };
}

/**
 * The public signup's chain: the abuse caps first, each short-circuiting so one
 * hammering number cannot burn a restaurant's day, then the same ceilings.
 */
export function signupBudget(
  clientAddress: string,
  restaurantId: string,
  opts: { demo?: boolean } = {}
): SmsBudget {
  return {
    async take(to) {
      if (!(await consumeRateLimit(`sms:phone:${to}`, SIGNUP_PER_PHONE_PER_HOUR, HOUR))) {
        return 'abuse';
      }
      if (!(await consumeRateLimit(`sms:ip:${clientAddress}`, SIGNUP_PER_IP_PER_HOUR, HOUR))) {
        return 'abuse';
      }
      return (await takeSpend(restaurantId, opts.demo)) ? true : 'exhausted';
    },
    refund: () => refundSpend(restaurantId)
  };
}

/**
 * A budget the caller has already taken, for a sender that must know before it
 * mints anything (a run issues the offer only once the text is affordable).
 * `deliver` still owns the refund.
 */
export function heldBudget(budget: SmsBudget): SmsBudget {
  return { take: async () => true, refund: () => budget.refund() };
}

// ---------------------------------------------------------------------------
// Pacing and the send itself.

/**
 * Spacing between provider calls. A run (a broadcast, a birthday) paces at 8/s,
 * under Resend's 10 requests/second per team. The hourly sequence goes far
 * slower on purpose: it shares that limit with the broadcast drain, and a 429
 * ends its email for the pass.
 */
export const RUN_GAP_MS = 125;
export const SEQUENCE_GAP_MS = 500;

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

interface EmailLeg extends LegCommon {
  channel: 'email';
  to: string;
  render: () => EmailMessage;
}

interface SmsLeg extends LegCommon {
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
        // A STOP we did not know about: cached, and skipped rather than failed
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
  call: () => Promise<Exclude<Settled, { status: 'no-budget' }>>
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

/**
 * Caches Twilio's own opt-out on the customer, guarded on `isNull` so a
 * concurrent send cannot clobber the first stamp. The column is a cache of
 * Twilio's block list, never the authority.
 */
async function cacheSmsOptOut(customerId: string): Promise<void> {
  await db
    .update(customer)
    .set({ smsOptedOutAt: new Date() })
    .where(and(eq(customer.id, customerId), isNull(customer.smsOptedOutAt)));
}
