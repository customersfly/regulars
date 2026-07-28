import { and, count, desc, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, campaignRun, customer, message, offer, restaurant } from './db/schema';
import { isEmailConfigured, sendEmail } from './email/resend';
import { broadcastEmail } from './email/templates/broadcast';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { paged, type PageRequest, type Paged } from './paging';
import { consumeRateLimit } from './rate-limit';
import { canEmail, canRequestReview, isPaused } from './sending';
import { toE164 } from './sms/phone';
import { welcomeOfferSms } from './sms/templates/welcome-offer';
import { isSmsConfigured, sendSms } from './sms/twilio';

/**
 * The failed-send worklist, and retrying one.
 *
 * ## Why a retry never leaves `failed`
 *
 * The whole safety of sending from an admin's request, rather than from a
 * queue, rests on the row's status not moving until the provider has answered.
 * Three readers depend on that:
 *
 * - `sweepStale` matches `pending`, so it cannot touch a row mid-retry. Setting
 *   one back to `pending` would be actively unsafe: the sweep compares against
 *   the *original* `createdAt`, so an old row would be flipped to `failed`
 *   again within the minute, possibly while the send is still in flight.
 * - `finishIfDrained` looks for `pending` rows on a run, so a retry cannot make
 *   a finished broadcast look unfinished.
 * - `dueRecipients` and `alreadyHandled` both test whether a row *exists*, not
 *   what it says. The row exists continuously here, so a drain tick or a cron
 *   pass running at the same moment can never also mail this guest.
 *
 * Deleting the row and re-sending would satisfy the same readers and is still
 * wrong: it loses the recipient from the broadcast's history, and for anything
 * but a welcome send it is the only record that the stage was ever attempted.
 *
 * ## Why it is an UPDATE for every kind
 *
 * A fresh INSERT is legal only for `kind = 'initial'` with no run — the two
 * unique indexes exempt it. An UPDATE is legal for all three, because it
 * changes no column either index is built on, so the row keeps the slot it
 * already holds. `message.attempts`' own comment settled this before it was
 * written: "A retry bumps this on the same row; a genuine re-send is a new
 * row." Inserting would also double-count — the owner dashboard counts `sent`
 * rows — so one delivered welcome would read as two.
 */

/** How a retry can decline, before anything is sent. */
export type RetryFailure =
  | 'not-failed'
  | 'already-retrying'
  | 'already-delivered'
  | 'cancelled'
  | 'paused'
  | 'opted-out'
  | 'not-configured'
  | 'bad-number'
  | 'offer-missing'
  | 'offer-expired'
  | 'offer-redeemed'
  | 'offer-not-redeemed'
  | 'no-review-url'
  | 'rate-limited'
  | 'send-failed';

export type RetryResult = { ok: true } | { ok: false; reason: RetryFailure };

/**
 * An admin clicking down a list of five thousand bounced broadcast rows would
 * otherwise spend the Resend quota one click at a time. The SMS budget is the
 * more important of the two — it is real money per message, and the signup path
 * guards its own sends with three separate caps.
 */
const EMAIL_RETRIES_PER_DAY = 100;
const SMS_RETRIES_PER_DAY = 50;

export type Channel = 'email' | 'sms';
export type MessageKind = 'initial' | 'reminder' | 'review-request';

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
  firstName: string;
  campaignName: string;
  offerCode: string | null;
  /** Why Retry is greyed out, or null when it is offered. */
  blockedReason: RetryFailure | null;
}

/**
 * One restaurant's failed sends, newest first.
 *
 * Only `status = 'failed'`. `skipped` rows are deliberate non-sends — a guest
 * who redeemed before their reminder went out — and retrying one would undo the
 * decision that produced it. Stale `pending` rows are not missing either: the
 * sweep settles every one of them `failed` within fifteen minutes, which is
 * what puts abandoned claims here rather than nowhere.
 */
export async function listFailedSends(
  restaurantId: string,
  req: PageRequest,
  now: Date = new Date()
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
        customerId: customer.id,
        firstName: customer.firstName,
        email: customer.email,
        emailOptedOutAt: customer.emailOptedOutAt,
        smsConsentAt: customer.smsConsentAt,
        smsOptedOutAt: customer.smsOptedOutAt,
        campaignName: campaign.name,
        campaignTemplateId: campaign.templateId,
        campaignStatus: campaign.status,
        runStatus: campaignRun.status,
        offerId: offer.id,
        offerCode: offer.code,
        offerExpiresAt: offer.expiresAt,
        offerRedeemedAt: offer.redeemedAt,
        pausedAt: restaurant.pausedAt,
        googleReviewUrl: restaurant.googleReviewUrl
      })
      .from(message)
      .innerJoin(customer, eq(message.customerId, customer.id))
      .innerJoin(campaign, eq(message.campaignId, campaign.id))
      .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
      .leftJoin(offer, eq(message.offerId, offer.id))
      // Left, because runId is null for everything that is not a broadcast.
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
      // `channel`, `kind` and `status` are plain text columns, narrowed at the
      // read boundary the way `broadcasts.ts` narrows a campaign's status.
      channel: r.channel as Channel,
      kind: r.kind as MessageKind,
      recipient: r.recipient,
      error: r.error,
      attempts: r.attempts,
      createdAt: r.createdAt,
      sentAt: r.sentAt,
      customerId: r.customerId,
      firstName: r.firstName,
      campaignName: r.campaignName,
      offerCode: r.offerCode,
      // Worked out here rather than on click, so the button is only offered
      // when it would do something. A Retry that can only fail is worse than
      // one that isn't there.
      blockedReason: blockingReason(r, now)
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

type Joined = {
  channel: string;
  kind: string;
  runId: string | null;
  campaignStatus: string;
  runStatus: string | null;
  emailOptedOutAt: Date | null;
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
  campaignTemplateId: string | null;
  offerId: string | null;
  offerExpiresAt: Date | null;
  offerRedeemedAt: Date | null;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
};

/**
 * Every precondition a retry has to satisfy, in one place so the list and the
 * send cannot disagree about what is retryable.
 *
 * The consent checks are the load-bearing ones. A guest may have unsubscribed
 * in the days since the send failed, and this button is the one path that would
 * otherwise mail them anyway — the drain and the cron both filter consent in
 * their own SQL, and neither of them runs here.
 */
function blockingReason(row: Joined, now: Date): RetryFailure | null {
  // Somebody stopped this broadcast, and the dialog they clicked through
  // promised nobody else would be emailed. The drain honours that in
  // `stillSending`; a Retry button that didn't would be the same hole through a
  // different door. A broadcast that merely *finished* is a different matter —
  // retrying the forty that failed out of two thousand is what this page is
  // for — so only `cancelled` blocks, never `sent` or `done`.
  if (row.campaignStatus === 'cancelled' || row.runStatus === 'cancelled') return 'cancelled';

  const rest = { pausedAt: row.pausedAt };
  if (isPaused(rest)) return 'paused';

  if (row.channel === 'email') {
    if (!canEmail(rest, { emailOptedOutAt: row.emailOptedOutAt })) return 'opted-out';
    if (!isEmailConfigured()) return 'not-configured';
  } else {
    if (!row.smsConsentAt || row.smsOptedOutAt) return 'opted-out';
    if (!isSmsConfigured()) return 'not-configured';
  }

  // Whether this send still deserves to happen, which is `stillEligible` from
  // sequence.ts generalised to cover the welcome and broadcast kinds too.
  if (row.kind === 'reminder') {
    if (!row.offerId) return 'offer-missing';
    if (row.offerRedeemedAt) return 'offer-redeemed';
    if (row.offerExpiresAt && row.offerExpiresAt <= now) return 'offer-expired';
  } else if (row.kind === 'review-request') {
    if (!row.offerId) return 'offer-missing';
    if (!row.offerRedeemedAt) return 'offer-not-redeemed';
    if (!canRequestReview({ pausedAt: row.pausedAt, googleReviewUrl: row.googleReviewUrl })) {
      return 'no-review-url';
    }
  } else {
    // A welcome send, or a broadcast. An announcement broadcast carries no
    // offer and needs none; anything else does, and mailing a dead code is
    // what `ensureOffer` already refuses to do in the drain.
    const needsOffer = row.campaignTemplateId !== null || row.offerId !== null;
    if (needsOffer) {
      if (!row.offerId) return 'offer-missing';
      if (row.offerRedeemedAt) return 'offer-redeemed';
      if (row.offerExpiresAt && row.offerExpiresAt <= now) return 'offer-expired';
    }
  }
  return null;
}

/**
 * Sends one failed message again, on the same row.
 *
 * Ordered claim-then-send, like everything else that mails a guest: the
 * `attempts` bump is a compare-and-set against the value just read, so two
 * admins double-clicking produce exactly one send. Crashing between the bump
 * and the settle leaves the row `failed` with a higher count and no send —
 * visible, retryable, and never a double-send.
 */
export async function retryMessage(
  restaurantId: string,
  messageId: string,
  origin: string,
  now: Date = new Date()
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
      customerId: customer.id,
      firstName: customer.firstName,
      email: customer.email,
      phone: customer.phone,
      unsubscribeToken: customer.unsubscribeToken,
      emailOptedOutAt: customer.emailOptedOutAt,
      smsConsentAt: customer.smsConsentAt,
      smsOptedOutAt: customer.smsOptedOutAt,
      campaignSubject: campaign.subject,
      campaignBody: campaign.body,
      campaignTemplateId: campaign.templateId,
      campaignStatus: campaign.status,
      runStatus: campaignRun.status,
      offerDescription: offer.description,
      offerCode: offer.code,
      offerToken: offer.token,
      offerExpiresAt: offer.expiresAt,
      offerRedeemedAt: offer.redeemedAt,
      restaurantName: restaurant.name,
      timezone: restaurant.timezone,
      contactEmail: restaurant.contactEmail,
      googleReviewUrl: restaurant.googleReviewUrl,
      pausedAt: restaurant.pausedAt
    })
    .from(message)
    .innerJoin(customer, eq(message.customerId, customer.id))
    .innerJoin(campaign, eq(message.campaignId, campaign.id))
    .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
    .leftJoin(offer, eq(message.offerId, offer.id))
    // Left, because runId is null for everything that is not a broadcast.
    .leftJoin(campaignRun, eq(message.runId, campaignRun.id))
    // Scoped in the query itself, so a message id posted from another
    // restaurant's page matches nothing rather than being looked up and then
    // checked.
    .where(and(eq(message.id, messageId), eq(message.restaurantId, restaurantId)))
    .limit(1);

  if (!row) return { ok: false, reason: 'not-failed' };
  if (row.status !== 'failed') return { ok: false, reason: 'not-failed' };

  const blocked = blockingReason(row, now);
  if (blocked) return { ok: false, reason: blocked };

  // The one place a retry could genuinely double-send. `message_scheduled_send_uq`
  // exempts `kind = 'initial'`, so a guest who submitted the signup form twice
  // legitimately has two welcome rows against one offer — and if one of them
  // succeeded, retrying the other mails the same code again.
  if (row.offerId && (await alreadySent(row.offerId, row.kind, row.channel, row.id))) {
    return { ok: false, reason: 'already-delivered' };
  }

  const perDay = row.channel === 'sms' ? SMS_RETRIES_PER_DAY : EMAIL_RETRIES_PER_DAY;
  if (!(await consumeRateLimit(`retry:${row.channel}:${restaurantId}`, perDay, 86_400))) {
    return { ok: false, reason: 'rate-limited' };
  }

  const to = row.channel === 'sms' ? toE164(row.phone) : row.email;
  if (!to) return { ok: false, reason: 'bad-number' };

  // The claim. Status stays `failed` throughout, so nothing else in the system
  // can observe this row as available or as in flight.
  const [claimed] = await db
    .update(message)
    .set({ attempts: sql`${message.attempts} + 1` })
    .where(
      and(
        eq(message.id, row.id),
        eq(message.restaurantId, restaurantId),
        eq(message.status, 'failed'),
        eq(message.attempts, row.attempts)
      )
    )
    .returning({ id: message.id });
  if (!claimed) return { ok: false, reason: 'already-retrying' };

  const sent =
    row.channel === 'sms'
      ? fromSms(await sendSms(to, buildSms(row, origin)))
      : fromEmail(await sendEmail(to, build(row, origin)));

  if (!sent.ok && sent.rateLimited) {
    // Nothing left the building and the row is already `failed` carrying the
    // right error, so there is no state to put back — the neat consequence of
    // never having moved it. The drain needs `releaseClaim` for this case only
    // because its row is `pending`.
    return { ok: false, reason: 'rate-limited' };
  }

  if (!sent.ok) {
    await db
      .update(message)
      .set({ error: (sent.error ?? 'send failed').slice(0, 200), recipient: to })
      .where(eq(message.id, row.id));
    return { ok: false, reason: 'send-failed' };
  }

  await db
    .update(message)
    .set({
      status: 'sent',
      sentAt: new Date(),
      // Overwriting is required, not merely tidy: `provider_id` is the webhook's
      // only lookup key. Overwrite it and a late bounce for the previous send
      // finds no row and is harmlessly ignored; keep the old one and that stale
      // bounce would flip this freshly-sent row straight back to `failed`.
      providerId: sent.providerId,
      error: null,
      // The webhook guards both of these with `is null` so a duplicate event
      // cannot move them. A retried row that kept the previous attempt's
      // timestamps would therefore silently discard this attempt's delivery and
      // click events forever.
      deliveredAt: null,
      clickedAt: null,
      recipient: to
    })
    .where(eq(message.id, row.id));

  return { ok: true };
}

/**
 * The two providers report success differently — Resend returns `id`, Twilio a
 * `sid`, and only Resend can say "declined on our own limits". Flattened here
 * so the settle below is one path rather than two.
 */
interface Delivered {
  ok: boolean;
  providerId: string | null;
  error: string | null;
  rateLimited: boolean;
}

function fromEmail(r: Awaited<ReturnType<typeof sendEmail>>): Delivered {
  return {
    ok: r.ok,
    providerId: r.id ?? null,
    error: r.error ?? null,
    rateLimited: Boolean(r.rateLimited)
  };
}

function fromSms(r: Awaited<ReturnType<typeof sendSms>>): Delivered {
  return {
    ok: r.ok,
    providerId: r.ok ? r.sid : null,
    error: r.ok ? null : r.error,
    // Twilio surfaces no equivalent, so an SMS retry never takes the refund
    // path — it settles the error onto the row like any other failure.
    rateLimited: false
  };
}

/** Whether some other row already delivered this exact send. */
async function alreadySent(
  offerId: string,
  kind: string,
  channel: string,
  exceptId: string
): Promise<boolean> {
  const [found] = await db
    .select({ one: sql<number>`1` })
    .from(message)
    .where(
      and(
        eq(message.offerId, offerId),
        eq(message.kind, kind),
        eq(message.channel, channel),
        eq(message.status, 'sent'),
        sql`${message.id} <> ${exceptId}`
      )
    )
    .limit(1);
  return Boolean(found);
}

/** The joined row `retryMessage` reads, as the builders below need it. */
interface BuildRow {
  kind: string;
  runId: string | null;
  offerId: string | null;
  firstName: string;
  unsubscribeToken: string;
  campaignSubject: string | null;
  campaignBody: string | null;
  offerDescription: string | null;
  offerCode: string | null;
  offerToken: string | null;
  offerExpiresAt: Date | null;
  restaurantName: string;
  timezone: string;
  contactEmail: string | null;
  googleReviewUrl: string | null;
}

/**
 * Re-renders the email this row was supposed to carry.
 *
 * A broadcast reads its copy straight off the campaign, which is safe because
 * `saveBroadcast` refuses to edit a campaign that is no longer a draft — once a
 * broadcast starts sending its subject and body are frozen, so the ledger row
 * and the campaign cannot disagree.
 *
 * The offer text comes from `offer.description`, deliberately not from the
 * template the drain reads. The drain joins the template because it is
 * *creating* an offer; here the offer exists, and its description is the
 * snapshot of what this guest was actually issued. Re-rendering from a template
 * that has since been edited would mail them something they were never given.
 */
function build(row: BuildRow, origin: string) {
  const unsubscribeUrl = `${origin}/unsubscribe?token=${row.unsubscribeToken}`;
  const contactEmail = row.contactEmail ?? undefined;

  if (row.kind === 'reminder') {
    return reminderEmail({
      restaurantName: row.restaurantName,
      firstName: row.firstName,
      offerDescription: row.offerDescription!,
      code: row.offerCode!,
      offerUrl: `${origin}/offer/${row.offerToken}`,
      expiresAt: row.offerExpiresAt!,
      timeZone: row.timezone,
      unsubscribeUrl,
      contactEmail
    });
  }

  if (row.kind === 'review-request') {
    return reviewRequestEmail({
      restaurantName: row.restaurantName,
      firstName: row.firstName,
      // blockingReason proved this is set.
      reviewUrl: row.googleReviewUrl!,
      unsubscribeUrl,
      contactEmail
    });
  }

  if (row.runId) {
    return broadcastEmail({
      restaurantName: row.restaurantName,
      firstName: row.firstName,
      subject: row.campaignSubject ?? '',
      body: row.campaignBody ?? '',
      unsubscribeUrl,
      contactEmail,
      offer: row.offerId
        ? {
            description: row.offerDescription!,
            code: row.offerCode!,
            url: `${origin}/offer/${row.offerToken}`,
            expiresAt: row.offerExpiresAt!,
            timeZone: row.timezone
          }
        : undefined
    });
  }

  return welcomeOfferEmail({
    restaurantName: row.restaurantName,
    firstName: row.firstName,
    offerDescription: row.offerDescription!,
    code: row.offerCode!,
    offerUrl: `${origin}/offer/${row.offerToken}`,
    expiresAt: row.offerExpiresAt!,
    timeZone: row.timezone,
    unsubscribeUrl,
    contactEmail
  });
}

/**
 * The SMS counterpart. Only the welcome offer is ever texted — the sequence and
 * broadcasts are email-only — so there is one shape here rather than four.
 */
function buildSms(row: BuildRow, origin: string) {
  return welcomeOfferSms({
    restaurantName: row.restaurantName,
    offerDescription: row.offerDescription!,
    code: row.offerCode!,
    offerUrl: `${origin}/offer/${row.offerToken}`
  });
}
