import {
  and,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { RESENDABLE_CAMPAIGN, RESENDABLE_RUN, broadcastStopped } from './broadcasts';
import { db } from './db';
import { campaign, campaignRun, customer, message, offer, restaurant } from './db/schema';
import { deliver, sendBudget, SKIP_TEXT, UNSENT_TEXT, type Ledger } from './delivery';
import { isEmailConfigured } from './email/resend';
import { giftsToShow, offerItemsJson, parseItems, type OfferItemSnapshot } from './offer-items';
import { paged, type PageRequest, type Paged } from './paging';
import { compose, messageTypeOf, type Message } from './messages';
import { firstActiveOfferText } from './automations';
import { consumeRateLimit } from './rate-limit';
import { rewardFriendName } from './referral-rewards';
import { REFERRAL_DEFAULTS } from './referrals';
import { canEmail, canRequestReview, canSms, isPaused, offerBlocksSend } from './sending';
import { toE164 } from './sms/phone';
import { isSmsConfigured } from './sms/twilio';

/**
 * The failed-send worklist, and retrying one.
 *
 * A retry stays `failed` on the same row until the provider answers: `sweepStale`
 * matches `pending`, `finishIfDrained` counts `pending`, and the drain and cron
 * test whether a row exists. See docs/decisions.md, "A retry is the same row".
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

export type Channel = 'email' | 'sms';
export type MessageKind = 'initial' | 'reminder' | 'review-request' | 'referral-invite';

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
 * Whether a sibling row already delivered this send, or outranks this one for
 * the right to retry it (among `failed` siblings, the lowest id wins).
 *
 * Literal `"message"."..."` qualifiers on purpose: inside a raw `sql` subquery
 * Drizzle renders an interpolated column unqualified, which would resolve
 * against `sib` and make this always false.
 */
const supersededSql = sql<boolean>`exists (
  select 1 from "message" sib
  where sib."offer_id" = "message"."offer_id"
    and sib."kind" = "message"."kind"
    and sib."channel" = "message"."channel"
    and sib."id" <> "message"."id"
    and (
      sib."status" = 'sent'
      or (sib."status" = 'failed' and sib."id" < "message"."id")
    )
)`;

/** The delivered half of `supersededSql`, for the wording alone. */
const siblingSentSql = sql<boolean>`exists (
  select 1 from "message" sib
  where sib."offer_id" = "message"."offer_id"
    and sib."kind" = "message"."kind"
    and sib."channel" = "message"."channel"
    and sib."id" <> "message"."id"
    and sib."status" = 'sent'
)`;

/** One restaurant's failed sends, newest first. `skipped` rows are deliberate non-sends and stay out. */
export async function listFailedSends(
  restaurantId: string,
  req: PageRequest
): Promise<Paged<FailedSendRow>> {
  const where = and(eq(message.restaurantId, restaurantId), eq(message.status, 'failed'));

  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: message.id,
        channel: message.channel,
        kind: message.kind,
        recipient: message.recipient,
        error: message.error,
        attempts: message.attempts,
        createdAt: message.createdAt,
        sentAt: message.sentAt,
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
        campaignName: campaign.name,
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
      })
      .from(message)
      .innerJoin(customer, eq(message.customerId, customer.id))
      .innerJoin(campaign, eq(message.campaignId, campaign.id))
      .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
      .leftJoin(offer, eq(message.offerId, offer.id))
      // Left: welcome, reminder and review sends carry no run. A run does not
      // mean "broadcast" either; the birthday job carries one too.
      .leftJoin(campaignRun, eq(message.runId, campaignRun.id))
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
    Number(totals?.total ?? 0),
    req
  );
}

/** How many sends are sitting failed, for the badge on the restaurant page. */
export async function countFailedSends(restaurantId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(message)
    .where(and(eq(message.restaurantId, restaurantId), eq(message.status, 'failed')));
  return Number(row?.total ?? 0);
}

/** Failed-send counts for every restaurant at once; restaurants with none are absent from the map. */
export async function failedSendCounts(): Promise<Map<string, number>> {
  const rows = await db
    .select({ restaurantId: message.restaurantId, total: count() })
    .from(message)
    .where(eq(message.status, 'failed'))
    .groupBy(message.restaurantId);
  return new Map(rows.map((row) => [row.restaurantId, Number(row.total)]));
}

type Joined = {
  id: string;
  channel: string;
  kind: string;
  runId: string | null;
  campaignStatus: string;
  runStatus: string | null;
  phone: string;
  emailOptedOutAt: Date | null;
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
  campaignType: string;
  campaignTemplateId: string | null;
  offerId: string | null;
  offerClickedAt: Date | null;
  offerRedeemedAt: Date | null;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
  /** What an invite would promise now. Only an invite's retry reads it. */
  rewardText: string | null;
  /** See `supersededSql`. */
  superseded: boolean;
  /** Of those two cases, whether it is the delivered one. Copy only. */
  siblingSent: boolean;
};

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
  if (broadcastStopped(row.campaignStatus, row.runStatus)) return 'cancelled';

  const rest = { pausedAt: row.pausedAt };
  if (isPaused(rest)) return 'paused';

  if (row.channel === 'email') {
    if (!canEmail(rest, { emailOptedOutAt: row.emailOptedOutAt })) return 'opted-out';
    if (!isEmailConfigured()) return 'not-configured';
  } else {
    if (!canSms(rest, row)) return 'opted-out';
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

  if (row.kind === 'review-request') {
    if (!canRequestReview({ pausedAt: row.pausedAt, googleReviewUrl: row.googleReviewUrl })) {
      return 'no-review-url';
    }
  }
  // An invite with nothing to promise. The programme being off is `cancelled`,
  // above: the invite is ledgered under the referral campaign.
  if (row.kind === 'referral-invite' && !row.rewardText) return 'offer-missing';
  return null;
}

/**
 * Sends one failed message again, on the same row. Claim-then-send: the
 * `attempts` bump is a compare-and-set, so two clicks produce one send.
 */
export async function retryMessage(
  restaurantId: string,
  messageId: string,
  origin: string
): Promise<RetryResult> {
  const [row] = await db
    .select({
      id: message.id,
      status: message.status,
      attempts: message.attempts,
      channel: message.channel,
      kind: message.kind,
      runId: message.runId,
      offerId: message.offerId,
      campaignId: message.campaignId,
      superseded: supersededSql,
      siblingSent: siblingSentSql,
      customerId: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      unsubscribeToken: customer.unsubscribeToken,
      referralCode: customer.referralCode,
      emailOptedOutAt: customer.emailOptedOutAt,
      smsConsentAt: customer.smsConsentAt,
      smsOptedOutAt: customer.smsOptedOutAt,
      rewardText: rewardTextSql,
      rewardCap: campaign.rewardCap,
      friendName: rewardFriendName(),
      campaignType: campaign.type,
      campaignSubject: campaign.subject,
      campaignBody: campaign.body,
      campaignSmsBody: campaign.smsBody,
      campaignTemplateId: campaign.templateId,
      campaignStatus: campaign.status,
      runStatus: campaignRun.status,
      offerItems: offerItemsJson(),
      offerChosenItemId: offer.chosenItemId,
      offerToken: offer.token,
      offerClickedAt: offer.clickedAt,
      offerRedeemedAt: offer.redeemedAt,
      restaurantName: restaurant.name,
      slug: restaurant.slug,
      timezone: restaurant.timezone,
      contactEmail: restaurant.contactEmail,
      googleReviewUrl: restaurant.googleReviewUrl,
      address: restaurant.address,
      logoKey: restaurant.logoKey,
      accent: restaurant.accent,
      redemption: restaurant.redemption,
      pausedAt: restaurant.pausedAt,
      isDemo: restaurant.isDemo
    })
    .from(message)
    .innerJoin(customer, eq(message.customerId, customer.id))
    .innerJoin(campaign, eq(message.campaignId, campaign.id))
    .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
    .leftJoin(offer, eq(message.offerId, offer.id))
    .leftJoin(campaignRun, eq(message.runId, campaignRun.id))
    // Scoped in the query, so a message id from another restaurant's page matches nothing.
    .where(and(eq(message.id, messageId), eq(message.restaurantId, restaurantId)))
    .limit(1);

  if (!row) return { ok: false, reason: 'not-failed' };
  if (row.status !== 'failed') return { ok: false, reason: 'not-failed' };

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
    offerItems: giftsToShow(parseItems(row.offerItems), row.offerChosenItemId)
  };
  const composed = compose(
    messageFor(rendered),
    {
      name: row.restaurantName,
      slug: row.slug,
      logoKey: row.logoKey,
      accent: row.accent,
      contactEmail: row.contactEmail,
      address: row.address,
      redemption: row.redemption,
      googleReviewUrl: row.googleReviewUrl
    },
    row,
    origin
  );
  const ledger = retryLedger(row, restaurantId);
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
      : await deliver({
          channel: 'email',
          to: row.email,
          render: composed.email,
          ledger
        });

  switch (outcome.status) {
    case 'sent':
      return { ok: true };
    case 'lost-claim':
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
 * The retry's ledger adapter: the claim is a compare-and-set bumping `attempts`
 * on the failed row itself, which stays `failed` while the provider is called.
 * Every outcome is written back onto that row, with the recipient as dialled.
 */
function retryLedger(
  row: Joined & { campaignId: string; customerId: string; attempts: number },
  restaurantId: string
): Ledger {
  const write = async (values: Partial<typeof message.$inferInsert>) => {
    await db.update(message).set(values).where(eq(message.id, row.id));
  };
  return {
    async claim() {
      // Status stays `failed`, so the guards re-assert every volatile
      // precondition: a cancel, pause or unsubscribe since the read leaves no
      // trace on this row for the compare-and-set to catch.
      const [claimed] = await db
        .update(message)
        .set({ attempts: sql`${message.attempts} + 1` })
        .where(and(...claimGuards(row, restaurantId)))
        .returning({ id: message.id });
      return Boolean(claimed);
    },
    async settle(recipient, outcome) {
      switch (outcome.status) {
        case 'sent':
          return write({
            status: 'sent',
            sentAt: new Date(),
            // `provider_id` is the webhook's only lookup key: keeping the old one
            // lets a late bounce for the previous send flip this row back to `failed`.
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
          // A STOP since the original send, in practice. Settled `skipped`: a row
          // left `failed` would invite another billed call to a blocked number.
          return write({ status: 'skipped', error: SKIP_TEXT[outcome.reason], recipient });
        case 'unsent':
          // Nothing went out and the row never left `failed`. The error is still
          // rewritten, or it keeps describing the original failure.
          return write({ error: UNSENT_TEXT[outcome.reason] });
        case 'no-budget':
          return;
      }
    }
  };
}

/**
 * Everything the claim UPDATE must be true of, evaluated by the database as it
 * takes the row. The sibling check is folded in because the compare-and-set
 * only serialises retries of the same row; two admins retrying two failed rows
 * for one offer would otherwise both send.
 */
function claimGuards(
  row: Joined & { campaignId: string; customerId: string; attempts: number },
  restaurantId: string
) {
  const one = { one: sql<number>`1` };
  const sib = alias(message, 'sib');

  return [
    eq(message.id, row.id),
    eq(message.restaurantId, restaurantId),
    eq(message.status, 'failed'),
    eq(message.attempts, row.attempts),

    notExists(
      db
        .select(one)
        .from(sib)
        .where(
          and(
            // A null offer id matches nothing: an announcement has no siblings.
            eq(sib.offerId, row.offerId ?? ''),
            eq(sib.kind, row.kind),
            eq(sib.channel, row.channel),
            ne(sib.id, row.id),
            or(eq(sib.status, 'sent'), and(eq(sib.status, 'failed'), lt(sib.id, row.id)))
          )
        )
    ),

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

    // Only a broadcast row has a run to still be running.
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
            row.channel === 'sms'
              ? and(isNotNull(customer.smsConsentAt), isNull(customer.smsOptedOutAt))
              : isNull(customer.emailOptedOutAt)
          )
        )
    )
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
