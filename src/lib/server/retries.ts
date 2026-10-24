import { and, count, desc, eq, exists, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { PgSelect } from 'drizzle-orm/pg-core';
import { db } from './db';
import { campaign, campaignRun, customer, message, offer, restaurant } from './db/schema';
import {
  deliver,
  retryLedger,
  sendBudget,
  type Channel,
  type LegOutcome,
  type MessageKind
} from './delivery';
import { isEmailConfigured } from './email/resend';
import { giftsToShow, offerItemsJson, type OfferItemSnapshot } from './offer-items';
import { paged, type PageRequest, type Paged } from './admin-lists';
import { compose, messageTypeOf, type Message } from './messages';
import { firstActiveOfferText } from './automations';
import { consumeRateLimit } from './rate-limit';
import { rewardFriendName } from './referral-rewards';
import { REFERRAL_DEFAULTS } from './referrals';
import {
  canRequestReview,
  emailEligible,
  emailEligibleRow,
  isPaused,
  offerAwaits,
  offerBlocksSend,
  smsEligible,
  smsEligibleRow
} from './sending';
import { toE164 } from '#lib/phone.js';
import { isSmsConfigured } from './sms/twilio';

/**
 * The failed-send worklist, and retrying one on the same row (`retryLedger`).
 * See docs/decisions.md, "A retry is the same row".
 */

/** How a retry can decline, before anything is sent. */
export type RetryFailure =
  | 'not-failed'
  | 'already-retrying'
  | 'already-delivered'
  | 'superseded'
  | 'cancelled'
  | 'paused'
  | 'opted-out'
  | 'not-configured'
  | 'bad-number'
  | 'offer-missing'
  | 'offer-clicked'
  | 'offer-redeemed'
  | 'offer-not-clicked'
  | 'no-review-url'
  | 'rate-limited'
  | 'send-failed';

export type RetryResult = { ok: true } | { ok: false; reason: RetryFailure };

// Caps an admin clicking down a long bounced list from spending the quota.
const EMAIL_RETRIES_PER_DAY = 100;
const SMS_RETRIES_PER_DAY = 50;

/**
 * Campaign and run statuses a failed send may still be re-sent from. An
 * allowlist, so a new terminal status blocks retries without anyone remembering
 * this file. A retry must permit `sent`/`done`, so it cannot reuse the drain's
 * `stillSending`.
 */
const RESENDABLE_CAMPAIGN: readonly string[] = ['active', 'sending', 'sent'];
const RESENDABLE_RUN: readonly string[] = ['running', 'done'];

/** Whether the row's campaign or run has been stopped, so no further mail may go out. */
export function sendStopped(campaignStatus: string, runStatus: string | null): boolean {
  if (!RESENDABLE_CAMPAIGN.includes(campaignStatus)) return true;
  return runStatus !== null && !RESENDABLE_RUN.includes(runStatus);
}

/**
 * The reward an invite promises: the first active offer of the campaign the row
 * is ledgered under, which for an invite is the referral campaign. Nothing but
 * an invite reads it.
 */
const rewardTextSql = firstActiveOfferText(sql`"message"."campaign_id"`);

export interface FailedSendRow {
  id: string;
  channel: Channel;
  kind: MessageKind;
  recipient: string;
  error: string | null;
  attempts: number;
  createdAt: Date;
  sentAt: Date | null;
  customerId: string;
  name: string;
  campaignName: string;
  /** Why Retry is greyed out, or null when it is offered. */
  blockedReason: RetryFailure | null;
}

/**
 * Whether another row for this send (same offer, stage and channel) matches
 * `which`. Literal `"message"."..."` qualifiers on purpose: inside a raw `sql`
 * subquery Drizzle renders an interpolated column unqualified, which would
 * resolve against `sib` and make this always false. In the claim UPDATE,
 * `"message"` is the row being taken.
 */
const sibling = (which: SQL) => sql<boolean>`exists (
  select 1 from "message" sib
  where sib."offer_id" = "message"."offer_id"
    and sib."kind" = "message"."kind"
    and sib."channel" = "message"."channel"
    and sib."id" <> "message"."id"
    and (${which})
)`;

/**
 * Whether a sibling row already delivered this send, or outranks this one for
 * the right to retry it (among `failed` siblings, the lowest id wins).
 */
const supersededSql = sibling(
  sql`sib."status" = 'sent' or (sib."status" = 'failed' and sib."id" < "message"."id")`
);

/** The delivered half of `supersededSql`, for the wording alone. */
const siblingSentSql = sibling(sql`sib."status" = 'sent'`);

/**
 * The columns `blockingReason` reads. The list and the retry both select them,
 * so the button and the send ask the same question of the same row.
 */
const blockingColumns = {
  id: message.id,
  channel: message.channel,
  kind: message.kind,
  runId: message.runId,
  superseded: supersededSql,
  siblingSent: siblingSentSql,
  customerId: customer.id,
  name: customer.name,
  email: customer.email,
  phone: customer.phone,
  emailOptedOutAt: customer.emailOptedOutAt,
  smsConsentAt: customer.smsConsentAt,
  smsOptedOutAt: customer.smsOptedOutAt,
  campaignType: campaign.type,
  campaignTemplateId: campaign.templateId,
  campaignStatus: campaign.status,
  runStatus: campaignRun.status,
  offerId: offer.id,
  offerClickedAt: offer.clickedAt,
  offerRedeemedAt: offer.redeemedAt,
  pausedAt: restaurant.pausedAt,
  googleReviewUrl: restaurant.googleReviewUrl,
  rewardText: rewardTextSql
};

/** The joins `blockingColumns` needs, on a select from `message`. */
function withRetryJoins<T extends PgSelect>(query: T) {
  return (
    query
      .innerJoin(customer, eq(message.customerId, customer.id))
      .innerJoin(campaign, eq(message.campaignId, campaign.id))
      .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
      .leftJoin(offer, eq(message.offerId, offer.id))
      // Left: welcome, reminder and review sends carry no run. A run does not
      // mean "broadcast" either; the birthday job carries one too.
      .leftJoin(campaignRun, eq(message.runId, campaignRun.id))
  );
}

/** One restaurant's failed sends, newest first. `skipped` rows are deliberate non-sends and stay out. */
export async function listFailedSends(
  restaurantId: string,
  req: PageRequest
): Promise<Paged<FailedSendRow>> {
  const where = and(eq(message.restaurantId, restaurantId), eq(message.status, 'failed'));

  const [rows, [totals]] = await Promise.all([
    withRetryJoins(
      db
        .select({
          ...blockingColumns,
          recipient: message.recipient,
          error: message.error,
          attempts: message.attempts,
          createdAt: message.createdAt,
          sentAt: message.sentAt,
          campaignName: campaign.name
        })
        .from(message)
        .$dynamic()
    )
      .where(where)
      .orderBy(desc(message.createdAt))
      .limit(req.perPage)
      .offset(req.offset),
    db.select({ total: count() }).from(message).where(where)
  ]);

  return paged(
    rows.map((r) => ({
      id: r.id,
      channel: r.channel as Channel,
      kind: r.kind as MessageKind,
      recipient: r.recipient,
      error: r.error,
      attempts: r.attempts,
      createdAt: r.createdAt,
      sentAt: r.sentAt,
      customerId: r.customerId,
      name: r.name,
      campaignName: r.campaignName,
      blockedReason: blockingReason(r)
    })),
    totals.total,
    req
  );
}

/**
 * Failed-send counts by restaurant, for the console's badges: every
 * restaurant's, or one's. Restaurants with none are absent from the map.
 */
export async function failedSendCounts(restaurantId?: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ restaurantId: message.restaurantId, total: count() })
    .from(message)
    .where(
      and(
        eq(message.status, 'failed'),
        restaurantId ? eq(message.restaurantId, restaurantId) : undefined
      )
    )
    .groupBy(message.restaurantId);
  return new Map(rows.map((row) => [row.restaurantId, row.total]));
}

/** A row as `blockingReason` reads it: `blockingColumns` over `withRetryJoins`. */
type Joined = Pick<RetryRow, keyof typeof blockingColumns>;

/**
 * Whether this send needs a live offer behind it. Only a broadcast varies, and
 * `campaign.template_id` is a broadcast's alone: on an automation row it is
 * always null, so reading it there would make `'offer-missing'` unreachable.
 */
function needsOffer(row: Joined): boolean {
  if (row.kind !== 'initial') return true;
  if (row.campaignType === 'broadcast') return row.campaignTemplateId !== null;
  return true;
}

/**
 * Every precondition a retry has to satisfy, so the list and the send cannot
 * disagree. Passing here offers the button; the claim UPDATE re-asserts every
 * volatile condition itself (`claimGuards`).
 */
function blockingReason(row: Joined): RetryFailure | null {
  if (sendStopped(row.campaignStatus, row.runStatus)) return 'cancelled';

  if (isPaused(row)) return 'paused';

  if (row.channel === 'email') {
    if (!emailEligibleRow(row)) return 'opted-out';
    if (!isEmailConfigured()) return 'not-configured';
  } else {
    if (!smsEligibleRow(row)) return 'opted-out';
    if (!isSmsConfigured()) return 'not-configured';
    // Checked before the send so an untextable number does not burn SMS budget.
    if (!toE164(row.phone)) return 'bad-number';
  }

  if (row.superseded) {
    return row.siblingSent ? 'already-delivered' : 'superseded';
  }

  if (needsOffer(row)) {
    if (!row.offerId) return 'offer-missing';
    const blocked = offerBlocksSend(row.kind, {
      clickedAt: row.offerClickedAt,
      redeemedAt: row.offerRedeemedAt
    });
    if (blocked) return blocked;
  }

  if (row.kind === 'review-request' && !canRequestReview(row)) return 'no-review-url';
  // An invite with nothing to promise. The programme being off is `cancelled`,
  // above: the invite is ledgered under the referral campaign.
  if (row.kind === 'referral-invite' && !row.rewardText) return 'offer-missing';
  return null;
}

/** A failed row with everything a retry re-checks and re-renders. Scoped to the restaurant, so another's id matches nothing. */
async function readForRetry(restaurantId: string, messageId: string) {
  const [row] = await withRetryJoins(
    db
      .select({
        ...blockingColumns,
        status: message.status,
        attempts: message.attempts,
        campaignId: message.campaignId,
        unsubscribeToken: customer.unsubscribeToken,
        referralCode: customer.referralCode,
        rewardCap: campaign.rewardCap,
        friendName: rewardFriendName(),
        campaignSubject: campaign.subject,
        campaignBody: campaign.body,
        campaignSmsBody: campaign.smsBody,
        offerItems: offerItemsJson(),
        offerChosenItemId: offer.chosenItemId,
        offerToken: offer.token,
        isDemo: restaurant.isDemo,
        sender: {
          name: restaurant.name,
          slug: restaurant.slug,
          logoKey: restaurant.logoKey,
          accent: restaurant.accent,
          contactEmail: restaurant.contactEmail,
          address: restaurant.address,
          redemption: restaurant.redemption,
          orderingUrl: restaurant.orderingUrl,
          orderingPhone: restaurant.orderingPhone,
          googleReviewUrl: restaurant.googleReviewUrl
        }
      })
      .from(message)
      .$dynamic()
  )
    .where(and(eq(message.id, messageId), eq(message.restaurantId, restaurantId)))
    .limit(1);
  return row;
}

type RetryRow = NonNullable<Awaited<ReturnType<typeof readForRetry>>>;

/**
 * Sends one failed message again, on the same row. Claim-then-send: the
 * `attempts` bump is a compare-and-set, so two clicks produce one send.
 */
export async function retryMessage(
  restaurantId: string,
  messageId: string,
  origin: string
): Promise<RetryResult> {
  const row = await readForRetry(restaurantId, messageId);
  if (row?.status !== 'failed') return { ok: false, reason: 'not-failed' };

  const blocked = blockingReason(row);
  if (blocked) return { ok: false, reason: blocked };

  // Rate limits are spent only after the checks, so a row that can never
  // succeed cannot eat the day's budget one click at a time.
  const perDay = row.channel === 'sms' ? SMS_RETRIES_PER_DAY : EMAIL_RETRIES_PER_DAY;
  if (!(await consumeRateLimit(`retry:${row.channel}:${restaurantId}`, perDay, 86_400))) {
    return { ok: false, reason: 'rate-limited' };
  }

  // The guest's pick alone once there is one, so a retry never offers a gift
  // the guest can no longer take.
  const rendered = {
    ...row,
    offerItems: giftsToShow(row.offerItems, row.offerChosenItemId)
  };
  const composed = compose(messageFor(rendered), row.sender, row, origin);
  const ledger = retryLedger(row.id, and(...claimGuards(row, restaurantId)));
  const outcome =
    row.channel === 'sms'
      ? await deliver({
          channel: 'sms',
          phone: row.phone,
          customerId: row.customerId,
          // The retry cap bounds clicks; the spend budget bounds the bill, and a
          // text refused on a spent budget answers to the same budget tomorrow.
          budget: sendBudget(restaurantId, { demo: row.isDemo }),
          render: composed.sms,
          ledger
        })
      : await deliver({ channel: 'email', to: row.email, render: composed.email, ledger });
  return resultOf(outcome);
}

/** What the admin is told about a retry the provider answered. */
function resultOf(outcome: LegOutcome): RetryResult {
  switch (outcome.status) {
    case 'sent':
      return { ok: true };
    case 'lost-claim':
      // Another click, or a guard: something changed since the row was read.
      return { ok: false, reason: 'already-retrying' };
    case 'no-budget':
      return { ok: false, reason: 'rate-limited' };
    case 'unsent':
      return {
        ok: false,
        reason: outcome.reason === 'throttled' ? 'rate-limited' : 'not-configured'
      };
    case 'skipped':
      // `blockingReason` refuses an unusable number before this; an opt-out is Twilio's news.
      return { ok: false, reason: outcome.reason === 'opted-out' ? 'opted-out' : 'bad-number' };
    case 'failed':
      return { ok: false, reason: 'send-failed' };
  }
}

/**
 * Everything the claim UPDATE must be true of, evaluated by the database as it
 * takes the row: the row stays `failed`, so a cancel, pause, unsubscribe or
 * click since the read leaves no trace for the compare-and-set to catch. The
 * sibling check (`supersededSql`, as the list asks it) is folded in because
 * the compare-and-set only serialises retries of the same row; two admins
 * retrying two failed rows for one offer would otherwise both send.
 */
function claimGuards(row: RetryRow, restaurantId: string) {
  const one = { one: sql<number>`1` };

  return [
    eq(message.restaurantId, restaurantId),
    eq(message.attempts, row.attempts),
    // An announcement's null offer id matches no sibling.
    sql`not ${supersededSql}`,

    exists(
      db
        .select(one)
        .from(restaurant)
        .where(and(eq(restaurant.id, restaurantId), isNull(restaurant.pausedAt)))
    ),

    exists(
      db
        .select(one)
        .from(campaign)
        .where(and(eq(campaign.id, row.campaignId), inArray(campaign.status, RESENDABLE_CAMPAIGN)))
    ),

    // Only a run's row (a broadcast, a birthday, a reward) has a run to check.
    row.runId
      ? exists(
          db
            .select(one)
            .from(campaignRun)
            .where(and(eq(campaignRun.id, row.runId), inArray(campaignRun.status, RESENDABLE_RUN)))
        )
      : undefined,

    exists(
      db
        .select(one)
        .from(customer)
        .where(
          and(
            eq(customer.id, row.customerId),
            row.channel === 'sms' ? smsEligible() : emailEligible()
          )
        )
    ),

    // A reminder retried after the guest used their gift, or a review request
    // after the offer lost its visit, must not go.
    row.offerId && needsOffer(row)
      ? exists(
          db
            .select(one)
            .from(offer)
            .where(and(eq(offer.id, row.offerId), offerAwaits(row.kind)))
        )
      : undefined
  ];
}

/** The joined row `retryMessage` reads, as the message it re-sends needs it. */
interface MessageRow {
  kind: string;
  offerId: string | null;
  referralCode: string;
  rewardText: string | null;
  rewardCap: number | null;
  friendName: string | null;
  campaignType: string;
  campaignSubject: string | null;
  campaignBody: string | null;
  campaignSmsBody: string | null;
  /** The gifts snapshotted at issue; never re-rendered from a template that may since have been edited. */
  offerItems: OfferItemSnapshot[];
  offerToken: string | null;
}

/**
 * The message this row was supposed to carry, rebuilt from the ledger. The
 * non-null assertions are `blockingReason`'s: a row that needs an offer, a
 * review link or a reward to promise is refused before it gets here.
 */
function messageFor(row: MessageRow): Message {
  const offer = { token: row.offerToken! };
  const gift = row.offerItems[0];
  const type = messageTypeOf(row.kind, row.campaignType);
  switch (type) {
    case 'welcome':
    case 'reminder':
      return { type, offer, gifts: row.offerItems };
    case 'birthday':
      return { type, offer, gift };
    case 'review-request':
      return { type, offer };
    case 'referral-invite':
      // As the reward reads today: an invite promises, it never snapshotted.
      return {
        type,
        referralCode: row.referralCode,
        reward: row.rewardText!,
        cap: row.rewardCap ?? REFERRAL_DEFAULTS.cap
      };
    case 'referral-reward':
      return { type, offer, gift, friendName: row.friendName ?? '' };
    case 'broadcast':
      // The copy as the campaign froze it once it started sending.
      return {
        type,
        copy: {
          subject: row.campaignSubject ?? '',
          body: row.campaignBody ?? '',
          smsBody: row.campaignSmsBody ?? ''
        },
        offer: row.offerId ? { ...offer, gift } : null
      };
  }
}
