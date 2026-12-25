import { SENDS_PER_REQUEST } from '$app/env/private';
import { and, asc, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { toE164 } from '#lib/phone.js';
import { db, type Db, type Tx } from '#lib/server/db/index.js';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerItem,
  offerTemplate,
  referralReward,
  restaurant,
  type Campaign,
  type Channel,
  type Customer,
  type Message,
  type MessageKind,
  type Offer,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { sendEmail } from '#lib/server/email/send.js';
import { canEmail, canRequestReview, canSms, offerBlocksSend } from '#lib/server/eligibility.js';
import { errorCode } from '#lib/server/error-code.js';
import {
  compose,
  DEFAULT_REWARD_CAP,
  type Composed,
  type Gift,
  type GuestMessage,
} from '#lib/server/messages.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { sendSms } from '#lib/server/sms/send.js';
import { textable } from '#lib/server/sms-countries.js';

/**
 * One message to one guest on one channel, and its `message` row. The only writer of those
 * rows and the only caller of the providers for guest mail, so what a provider's answer means
 * is decided once, here. Never throws for provider trouble; a claim it cannot write throws,
 * because a send we cannot record is a send we must not make.
 */

export interface Leg {
  channel: Channel;
  kind: MessageKind;
  restaurant: Pick<Restaurant, 'id' | 'isDemo'>;
  customer: Pick<Customer, 'id' | 'email' | 'phone'>;
  campaignId: string;
  /** Null for an announcement broadcast and nothing else. */
  offerId: string | null;
  /** The broadcast or birthday run; writing it is the run's claim on this guest. */
  runId?: string | null;
  message: Composed;
  /**
   * Asked after the claim, before the send: a row selected a moment ago can go stale. `skip`
   * settles the row; `release` gives the claim back (a pause), so the guest stays owed.
   */
  recheck?: () => Promise<'send' | 'skip' | 'release'>;
}

/**
 * Provider calls one request may still make. A Worker on the Free plan may make 50 subrequests
 * a request, past which every call throws and would be recorded as a failed send; every loop
 * that sends checks `left` before a new leg and hands the budget to `deliver`, which spends it.
 */
export interface SendBudget {
  left: number;
}

/**
 * The default ceiling: a queued batch (20 guests, both channels) is 40 calls, inside the
 * Workers Free plan's 50 subrequests. A development build runs in Node, which has no such
 * limit, so a local campaign is held back only by the request's deadline.
 */
const SENDS_PER_REQUEST_DEFAULT = import.meta.env.DEV ? 10_000 : 40;

/** A fresh budget of `SENDS_PER_REQUEST` provider calls. */
export function sendBudget(): SendBudget {
  const ceiling = Number.parseInt(SENDS_PER_REQUEST, 10);
  return { left: ceiling > 0 ? ceiling : SENDS_PER_REQUEST_DEFAULT };
}

export type SkipReason = 'opted-out' | 'undialable' | 'ineligible';
/** Nothing went out and the guest is still owed it: a later pass may try again. */
export type UnsentReason = 'throttled' | 'unconfigured' | 'capped';

export type DeliveryOutcome =
  | { status: 'sent'; messageId: string; providerId: string }
  | { status: 'failed'; messageId: string; error: string }
  | { status: 'skipped'; messageId: string; reason: SkipReason }
  /** The claim was given back (or, for the welcome and "Send again", never kept). */
  | { status: 'unsent'; reason: UnsentReason }
  /** The re-check found the restaurant paused: the claim was given back, the guest still owed. */
  | { status: 'unsent'; reason: 'paused' }
  /** Another sender holds this send. Nothing was done. */
  | { status: 'claimed-elsewhere' };

/** Daily texts: per restaurant so one broadcast cannot starve the rest, and in all. */
export const SMS_DAILY_CAP = { restaurant: 500, demo: 100, global: 1500 } as const;

const SKIP_TEXT: Record<SkipReason, string> = {
  'opted-out': '21610: recipient opted out',
  undialable: 'Unusable phone number',
  ineligible: 'No longer due when its turn came',
};

const UNSENT_TEXT: Record<UnsentReason | 'paused', string> = {
  throttled: 'Provider rate limit reached; not sent.',
  unconfigured: 'Provider not configured; not sent.',
  capped: 'Daily text limit reached; not sent.',
  paused: 'Restaurant paused; not sent.',
};

/** A row's `error` is bounded; provider messages are not. */
const bounded = (text: string) => text.slice(0, 200);

type Attempt =
  | { status: 'sent'; providerId: string }
  | { status: 'failed'; error: string }
  | { status: 'skipped'; reason: SkipReason }
  | { status: 'unsent'; reason: UnsentReason | 'paused'; error?: string };

/**
 * How the row is held. `claim`: a `pending` row inserted against the claim indexes and
 * committed before the call (every scheduled and run send). `record`: written after the send,
 * for the welcome, which has no claim index (a guest who signs up again is mailed again).
 * `again`: a failed row "Send again" moved back to `pending`.
 */
type Hold = 'claim' | 'record' | 'again';

/** Sends one leg and settles its row, spending `budget` on a provider call. */
export async function deliver(leg: Leg, budget?: SendBudget): Promise<DeliveryOutcome> {
  const recipient = recipientOf(leg);
  if (leg.kind === 'welcome') {
    const id = crypto.randomUUID();
    const result = await attempt(leg, id, recipient, `message/${id}`, budget);
    return settle('record', leg, id, recipient, result);
  }
  const [claimed] = await db()
    .insert(message)
    .values({ ...rowOf(leg), recipient, status: 'pending' })
    .onConflictDoNothing()
    .returning({ id: message.id });
  if (!claimed) return { status: 'claimed-elsewhere' };
  const result = await attempt(leg, claimed.id, recipient, `message/${claimed.id}`, budget);
  return settle('claim', leg, claimed.id, recipient, result);
}

// The number as dialled, or as typed when it cannot be dialled (the row says which).
function recipientOf(leg: Leg): string {
  return leg.channel === 'email'
    ? leg.customer.email
    : (toE164(leg.customer.phone) ?? leg.customer.phone);
}

function rowOf(leg: Leg) {
  return {
    restaurantId: leg.restaurant.id,
    customerId: leg.customer.id,
    campaignId: leg.campaignId,
    offerId: leg.offerId,
    runId: leg.runId ?? null,
    channel: leg.channel,
    kind: leg.kind,
  };
}

async function attempt(
  leg: Leg,
  id: string,
  recipient: string,
  idempotencyKey: string,
  budget?: SendBudget,
): Promise<Attempt> {
  const verdict = leg.recheck ? await leg.recheck() : 'send';
  if (verdict === 'skip') return { status: 'skipped', reason: 'ineligible' };
  if (verdict === 'release') return { status: 'unsent', reason: 'paused' };

  if (leg.channel === 'email') {
    if (budget) budget.left -= 1;
    const sent = await sendEmail({
      ...leg.message.email(),
      to: recipient,
      idempotencyKey,
      tags: [{ name: 'message_id', value: id }],
    });
    if (sent.status === 'sent') return { status: 'sent', providerId: sent.id };
    if (sent.status === 'failed') return { status: 'failed', error: bounded(sent.error) };
    return sent.status === 'throttled'
      ? { status: 'unsent', reason: 'throttled', error: bounded(sent.error) }
      : { status: 'unsent', reason: 'unconfigured' };
  }

  const dialable = toE164(recipient);
  if (!dialable || !textable(dialable)) return { status: 'skipped', reason: 'undialable' };
  if (!(await withinSmsCaps(leg.restaurant))) return { status: 'unsent', reason: 'capped' };
  if (budget) budget.left -= 1;
  const texted = await sendSms(recipient, leg.message.sms());
  switch (texted.status) {
    case 'sent':
      return { status: 'sent', providerId: texted.id };
    case 'opted-out':
      return { status: 'skipped', reason: 'opted-out' };
    case 'throttled':
      return { status: 'unsent', reason: 'throttled', error: bounded(texted.error) };
    case 'unconfigured':
      return { status: 'unsent', reason: 'unconfigured' };
    case 'failed':
      return { status: 'failed', error: bounded(texted.error) };
  }
}

/** One count per cap, restaurant first; a refusal is not refunded. */
async function withinSmsCaps(r: Pick<Restaurant, 'id' | 'isDemo'>): Promise<boolean> {
  const cap = r.isDemo ? SMS_DAILY_CAP.demo : SMS_DAILY_CAP.restaurant;
  return (
    (await consumeRateLimit(`sms:day:${r.id}`, cap, 86_400)) &&
    (await consumeRateLimit('sms:day:all', SMS_DAILY_CAP.global, 86_400))
  );
}

/**
 * Writes what came of the attempt. Never throws: the send already happened or did not, and a
 * row left `pending` is settled `failed` by `sweepStaleClaims`.
 */
async function settle(
  hold: Hold,
  leg: Leg,
  id: string,
  recipient: string,
  result: Attempt,
): Promise<DeliveryOutcome> {
  let values: Partial<typeof message.$inferInsert> | null;
  let outcome: DeliveryOutcome;
  switch (result.status) {
    case 'sent':
      values = { status: 'sent', providerId: result.providerId, sentAt: new Date(), error: null };
      outcome = { status: 'sent', messageId: id, providerId: result.providerId };
      break;
    case 'failed':
      values = { status: 'failed', error: result.error };
      outcome = { status: 'failed', messageId: id, error: result.error };
      break;
    case 'skipped':
      values = { status: 'skipped', error: SKIP_TEXT[result.reason] };
      outcome = { status: 'skipped', messageId: id, reason: result.reason };
      break;
    case 'unsent': {
      const error = result.error ?? UNSENT_TEXT[result.reason];
      // The welcome has no owed state to return to, so a refusal is a failure to show.
      const keep = hold === 'again' || (hold === 'record' && result.reason !== 'unconfigured');
      values = keep ? { status: 'failed', error } : null;
      outcome =
        hold === 'record' && keep
          ? { status: 'failed', messageId: id, error }
          : { status: 'unsent', reason: result.reason };
    }
  }

  try {
    await db().transaction(async (tx) => {
      if (result.status === 'skipped' && result.reason === 'opted-out') {
        // A cache of Twilio's block list; the first stamp is kept.
        await tx
          .update(customer)
          .set({ smsOptedOutAt: new Date() })
          .where(and(eq(customer.id, leg.customer.id), isNull(customer.smsOptedOutAt)));
      }
      await write(tx, hold, leg, id, recipient, values);
    });
  } catch (e) {
    console.error(`delivery: could not settle message ${id}: ${errorCode(e)}`);
  }
  return outcome;
}

async function write(
  q: Db | Tx,
  hold: Hold,
  leg: Leg,
  id: string,
  recipient: string,
  values: Partial<typeof message.$inferInsert> | null,
): Promise<void> {
  if (hold === 'record') {
    if (values) {
      await q.insert(message).values({ ...rowOf(leg), id, recipient, status: 'failed', ...values });
    }
  } else if (values) {
    // Unconditional on status: a sweep that raced the call must not hide a real send.
    await q
      .update(message)
      .set({ ...values, recipient })
      .where(eq(message.id, id));
  } else {
    // Released: the guest is still owed it, and the next pass claims it again.
    await q.delete(message).where(eq(message.id, id));
  }
}

/** Why "Send again" declined before sending anything. */
export type SendAgainRefusal =
  | 'not-found'
  | 'not-failed'
  | 'stopped'
  | 'paused'
  | 'opted-out'
  | 'offer-used'
  | 'offer-unused'
  | 'no-review-url'
  | 'nothing-to-send';

export type SendAgainOutcome =
  | Exclude<DeliveryOutcome, { reason: 'paused' }>
  | { status: 'refused'; reason: SendAgainRefusal };

/**
 * Refusals nobody can undo: the row is settled `skipped` so it leaves the failed list. A pause
 * or a missing review link can be fixed, so those rows stay failed.
 */
const NO_LONGER_OWED: Partial<Record<SendAgainRefusal, string>> = {
  stopped: 'Its campaign or run was stopped',
  'opted-out': 'The guest opted out of this channel',
  'offer-used': 'The guest already used the gift',
  'offer-unused': 'The guest has not used the gift',
  'nothing-to-send': 'Nothing left to send',
};

/** Whether "Send again" settled the row because the guest is no longer owed it. */
export function noLongerOwed(reason: SendAgainRefusal): boolean {
  return reason in NO_LONGER_OWED;
}

/**
 * Sends a failed row again, as the same row. Re-checks what could have changed (consent, the
 * pause, a stopped campaign or run, the offer's state), then moves it `failed` to `pending`
 * with one conditional UPDATE, so two clicks make one send. The caller has authorised the
 * restaurant; a message of another restaurant is `not-found`.
 */
export async function sendAgain(
  restaurantId: string,
  messageId: string,
  origin: string,
): Promise<SendAgainOutcome> {
  const [row] = await db()
    .select({
      message,
      customer,
      restaurant,
      campaign,
      offer,
      runStatus: campaignRun.status,
    })
    .from(message)
    .innerJoin(customer, eq(message.customerId, customer.id))
    .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
    .innerJoin(campaign, eq(message.campaignId, campaign.id))
    .leftJoin(offer, eq(message.offerId, offer.id))
    .leftJoin(campaignRun, eq(message.runId, campaignRun.id))
    .where(and(eq(message.id, messageId), eq(message.restaurantId, restaurantId)))
    .limit(1);
  if (!row) return { status: 'refused', reason: 'not-found' };
  const { message: sent, customer: guest, restaurant: from } = row;
  const refuse = async (reason: SendAgainRefusal) => {
    const why = NO_LONGER_OWED[reason];
    if (why) {
      await db()
        .update(message)
        .set({ status: 'skipped', error: why })
        .where(and(eq(message.id, sent.id), eq(message.status, 'failed')));
    }
    return { status: 'refused', reason } as const;
  };
  if (sent.status !== 'failed') return refuse('not-failed');
  // Welcome rows have no claim index: only the oldest failed one may be retried, and none
  // once another went out or is going.
  if (sent.kind === 'welcome' && (await welcomeSuperseded(sent))) {
    await db()
      .update(message)
      .set({ status: 'skipped', error: 'Superseded by another welcome to this guest' })
      .where(and(eq(message.id, sent.id), eq(message.status, 'failed')));
    return { status: 'skipped', messageId: sent.id, reason: 'ineligible' };
  }
  if (['draft', 'cancelled'].includes(row.campaign.status) || row.runStatus === 'cancelled') {
    return refuse('stopped');
  }
  if (from.pausedAt) return refuse('paused');
  const reachable = sent.channel === 'email' ? canEmail(from, guest) : canSms(from, guest);
  if (!reachable) return refuse('opted-out');
  if (row.offer) {
    const blocked = offerBlocksSend(sent.kind, row.offer);
    if (blocked) return refuse(blocked);
  }
  if (sent.kind === 'review-request' && !canRequestReview(from)) return refuse('no-review-url');

  const rebuilt = await rebuild(sent, row.campaign, row.offer, guest);
  if (!rebuilt) return refuse('nothing-to-send');

  // The claim is dated now: `sweepStaleClaims` reads a claim's age from `created_at`, and the
  // original date would let it settle this attempt as failed while the provider call is open.
  const [taken] = await db()
    .update(message)
    .set({ status: 'pending', error: null, createdAt: sql`now()` })
    .where(and(eq(message.id, sent.id), eq(message.status, 'failed')))
    .returning({ id: message.id });
  if (!taken) return { status: 'claimed-elsewhere' };

  const leg: Leg = {
    channel: sent.channel,
    kind: sent.kind,
    restaurant: from,
    customer: guest,
    campaignId: sent.campaignId,
    offerId: sent.offerId,
    runId: sent.runId,
    message: compose(rebuilt, from, guest, origin),
  };
  const recipient = recipientOf(leg);
  // A fresh key: Resend would answer a repeated one with the first attempt's result.
  const key = `message/${sent.id}/again/${Date.now()}`;
  const result = await attempt(leg, sent.id, recipient, key);
  // This leg has no re-check, so it is never released for a pause.
  return (await settle('again', leg, sent.id, recipient, result)) as SendAgainOutcome;
}

const sibling = alias(message, 'sibling');

/** Another welcome on this row's channel was sent, is in flight, or failed before this one. */
async function welcomeSuperseded(row: Message): Promise<boolean> {
  const [found] = await db()
    .select({ id: sibling.id })
    .from(sibling)
    .innerJoin(message, eq(message.id, row.id))
    .where(
      and(
        eq(sibling.customerId, message.customerId),
        eq(sibling.campaignId, message.campaignId),
        eq(sibling.channel, message.channel),
        eq(sibling.kind, 'welcome'),
        ne(sibling.id, message.id),
        or(
          inArray(sibling.status, ['sent', 'pending']),
          and(
            eq(sibling.status, 'failed'),
            sql`(${sibling.createdAt}, ${sibling.id}) < (${message.createdAt}, ${message.id})`,
          ),
        ),
      ),
    )
    .limit(1);
  return found !== undefined;
}

/** The message a ledger row carried, read back from what it points at. Null if nothing is left. */
async function rebuild(
  sent: Message,
  from: Campaign,
  issued: Offer | null,
  guest: Customer,
): Promise<GuestMessage | null> {
  const gifts: Gift[] = issued
    ? (
        await db()
          .select({
            id: offerItem.id,
            description: offerItem.description,
            promoCode: offerItem.promoCode,
            orderingUrl: offerItem.orderingUrl,
          })
          .from(offerItem)
          .where(eq(offerItem.offerId, issued.id))
          .orderBy(asc(offerItem.position), asc(offerItem.id))
      )
        // The guest's pick alone once there is one: never offer a gift they can no longer take.
        .filter((item) => !issued.chosenItemId || item.id === issued.chosenItemId)
    : [];
  const token = issued?.token ?? '';

  switch (sent.kind) {
    case 'welcome':
    case 'reminder':
      return gifts.length ? { kind: sent.kind, token, gifts } : null;
    case 'birthday':
      return gifts[0] ? { kind: 'birthday', token, gift: gifts[0] } : null;
    case 'review-request':
      return issued ? { kind: 'review-request', token } : null;
    case 'referral-invite': {
      // Ledgered under the referral campaign: the reward is its first active gift as it reads now.
      const [reward] = await db()
        .select({ description: offerTemplate.description })
        .from(offerTemplate)
        .where(and(eq(offerTemplate.campaignId, from.id), isNull(offerTemplate.retiredAt)))
        .orderBy(asc(offerTemplate.position), asc(offerTemplate.createdAt))
        .limit(1);
      if (!reward) return null;
      const cap = from.rewardCap ?? DEFAULT_REWARD_CAP;
      return {
        kind: 'referral-invite',
        referralCode: guest.referralCode,
        reward: reward.description,
        cap,
      };
    }
    case 'referral-reward': {
      if (!gifts[0] || !issued?.rewardId) return null;
      const [friend] = await db()
        .select({ name: customer.name })
        .from(referralReward)
        .innerJoin(customer, eq(referralReward.friendId, customer.id))
        .where(eq(referralReward.id, issued.rewardId));
      return { kind: 'referral-reward', token, gift: gifts[0], friendName: friend?.name ?? '' };
    }
    case 'broadcast': {
      const copy = {
        subject: from.subject ?? '',
        body: from.body ?? '',
        smsBody: from.smsBody ?? '',
      };
      if (issued && !gifts[0]) return null;
      return { kind: 'broadcast', copy, offer: issued ? { token, gift: gifts[0] } : null };
    }
  }
}

/**
 * Settles claims whose provider call never reported back (the Worker died mid-send) as
 * `failed`, for a person to look at: the message may well have gone out. Returns how many.
 */
export async function sweepStaleClaims(olderThanMinutes = 15): Promise<number> {
  const swept = await db()
    .update(message)
    .set({
      status: 'failed',
      error: 'No answer from the provider was recorded. Check before sending again.',
    })
    .where(
      and(
        eq(message.status, 'pending'),
        lt(message.createdAt, sql`now() - make_interval(mins => ${olderThanMinutes})`),
      ),
    )
    .returning({ id: message.id });
  return swept.length;
}
