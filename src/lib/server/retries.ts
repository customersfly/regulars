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
import { isEmailConfigured, sendEmail } from './email/resend';
import { birthdayEmail } from './email/templates/birthday';
import { broadcastEmail } from './email/templates/broadcast';
import { reminderEmail } from './email/templates/reminder';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { logoUrl } from './logos';
import { giftsToShow, offerItemsJson, parseItems, type OfferItemSnapshot } from './offer-items';
import { smsOfferText } from '$lib/offer-text';
import { paged, type PageRequest, type Paged } from './paging';
import { consumeRateLimit } from './rate-limit';
import {
  reviewRequestEmailFor,
  reviewRequestSmsFor,
  type ReviewRequestContext
} from './review-request';
import { canEmail, canRequestReview, canSms, isPaused, offerBlocksSend } from './sending';
import { consumeSendSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { birthdaySms } from './sms/templates/birthday';
import { broadcastSms } from './sms/templates/broadcast';
import { reminderSms } from './sms/templates/reminder';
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
  name: string;
  campaignName: string;
  /** Why Retry is greyed out, or null when it is offered. */
  blockedReason: RetryFailure | null;
}

/**
 * One restaurant's failed sends, newest first.
 *
 * Only `status = 'failed'`. `skipped` rows are deliberate non-sends — a guest
 * who used their link before their reminder went out — and retrying one would
 * undo the decision that produced it. Stale `pending` rows are not missing either: the
 * sweep settles every one of them `failed` within fifteen minutes, which is
 * what puts abandoned claims here rather than nowhere.
 */
/**
 * Whether some other row has already delivered this send, or outranks this one
 * for the right to try it.
 *
 * Two things at once, because they are the same question. A sibling already
 * `sent` means this row is a duplicate — `message_scheduled_send_uq` exempts
 * `kind = 'initial'` on purpose, so a guest who submitted the signup form twice
 * really does have two welcome rows against one offer. And among sibling rows
 * that are all still `failed`, exactly one — the lowest id — is retryable, so
 * that two admins working the same offer cannot each claim a different row and
 * both send. Ordering by id is arbitrary but stable, which is all it needs to
 * be to make the winner deterministic rather than a race.
 *
 * Written with literal `"message"."..."` qualifiers rather than interpolated
 * Drizzle columns: inside a raw `sql` subquery Drizzle renders an interpolated
 * column unqualified, which here would silently resolve against `sib` and make
 * this always false.
 *
 * `offer_id` is null for an announcement broadcast, so the comparison is never
 * true and no row is ever superseded — correct, since those are already unique
 * per recipient per run.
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
        // Read for `needsOffer`: whether a row needs an offer behind it is a
        // question about what the campaign *is*, and only a broadcast varies.
        campaignType: campaign.type,
        campaignTemplateId: campaign.templateId,
        campaignStatus: campaign.status,
        runStatus: campaignRun.status,
        offerId: offer.id,
        offerClickedAt: offer.clickedAt,
        offerRedeemedAt: offer.redeemedAt,
        pausedAt: restaurant.pausedAt,
        googleReviewUrl: restaurant.googleReviewUrl
      })
      .from(message)
      .innerJoin(customer, eq(message.customerId, customer.id))
      .innerJoin(campaign, eq(message.campaignId, campaign.id))
      .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
      .leftJoin(offer, eq(message.offerId, offer.id))
      // Left, because plenty of sends carry no run at all — a welcome offer, a
      // reminder, a review request. It does NOT mean "not a broadcast": a
      // birthday carries a run too, which is why `build` dispatches on the
      // campaign's type rather than on the presence of this one.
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
      name: r.name,
      campaignName: r.campaignName,
      // Worked out here rather than on click, so the button is only offered
      // when it would do something. A Retry that can only fail is worse than
      // one that isn't there.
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

/**
 * The same count for every restaurant at once, for the console's list: the
 * failed-send count is the only red number in the product, and a list that
 * hid it behind Manage → Failed sends had an admin opening every restaurant to
 * find the one that needed them. Restaurants with no failures are absent from
 * the map, which is what lets the card zero-suppress without a second check.
 */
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
  /** 'welcome' | 'birthday' | 'broadcast' — see `needsOffer`. */
  campaignType: string;
  campaignTemplateId: string | null;
  offerId: string | null;
  offerClickedAt: Date | null;
  offerRedeemedAt: Date | null;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
  /** Whether a sibling row already sent this, or outranks it — see `supersededSql`. */
  superseded: boolean;
  /** Of those two cases, whether it is the delivered one. Copy only. */
  siblingSent: boolean;
};

/**
 * Whether this send needs a live offer behind it.
 *
 * A reminder and a review request always do, whatever issued the offer. So does
 * an automation's own message: a welcome or a birthday is an offer, and one
 * with no gift behind it is nothing to re-render.
 *
 * A **broadcast** is the case that varies, and `campaign.template_id` is what
 * tells the two shapes apart — the same `Boolean(templateId)` test the drain
 * uses to decide whether it is dropping offers at all. That column is a
 * broadcast's alone now (decisions.md §52), which is why it is read only on
 * that branch: on an automation row it is always null, and reading it there
 * would have made this whole function collapse to `offerId !== null` and
 * `blockingReason`'s `'offer-missing'` unreachable.
 */
function needsOffer(row: Joined): boolean {
  if (row.kind === 'reminder' || row.kind === 'review-request') return true;
  if (row.campaignType === 'broadcast') return row.campaignTemplateId !== null;
  return true;
}

/**
 * Every precondition a retry has to satisfy, in one place so the list and the
 * send cannot disagree about what is retryable.
 *
 * The consent checks are the load-bearing ones. A guest may have unsubscribed
 * in the days since the send failed, and this button is the one path that would
 * otherwise mail them anyway — the drain and the cron both filter consent in
 * their own SQL, and neither of them runs here.
 *
 * Everything volatile that this decides on is *also* re-asserted inside the
 * claim UPDATE, so passing here is a reason to offer the button, not a licence
 * to send. See `claimGuards`.
 */
function blockingReason(row: Joined): RetryFailure | null {
  // Somebody stopped this broadcast, and the dialog they clicked through
  // promised nobody else would be emailed. The drain honours that in
  // `stillSending`; a Retry button that didn't would be the same hole through a
  // different door. `broadcastStopped` is an allowlist, so a status nobody has
  // thought of yet blocks here exactly as it already stops the drain.
  if (broadcastStopped(row.campaignStatus, row.runStatus)) return 'cancelled';

  const rest = { pausedAt: row.pausedAt };
  if (isPaused(rest)) return 'paused';

  if (row.channel === 'email') {
    if (!canEmail(rest, { emailOptedOutAt: row.emailOptedOutAt })) return 'opted-out';
    if (!isEmailConfigured()) return 'not-configured';
  } else {
    if (!canSms(rest, row)) return 'opted-out';
    if (!isSmsConfigured()) return 'not-configured';
    // Checked here rather than only at send time, so a number we can never text
    // greys the button out instead of offering a retry that burns a slice of
    // the restaurant's daily SMS budget to discover the same thing.
    if (!toE164(row.phone)) return 'bad-number';
  }

  // Another row already delivered this, or is the one that gets to try it.
  // Told apart only for the copy: "already sent" and "a sibling has the claim"
  // are the same rule but read very differently to whoever is looking at the
  // list wondering why the button is grey.
  if (row.superseded) {
    return row.siblingSent ? 'already-delivered' : 'superseded';
  }

  if (needsOffer(row)) {
    if (!row.offerId) return 'offer-missing';
    // The rule itself is shared with the cron sequence, which asks the same
    // question of a freshly re-read offer: a reminder is dead once the guest
    // used their gift, online or in store, and a review request needs one of
    // those to have happened.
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
      emailOptedOutAt: customer.emailOptedOutAt,
      smsConsentAt: customer.smsConsentAt,
      smsOptedOutAt: customer.smsOptedOutAt,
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
      redemption: restaurant.redemption,
      pausedAt: restaurant.pausedAt,
      // The demo runs a tighter SMS spend cap, and a retried text answers to
      // the same ceiling the original send did.
      isDemo: restaurant.isDemo
    })
    .from(message)
    .innerJoin(customer, eq(message.customerId, customer.id))
    .innerJoin(campaign, eq(message.campaignId, campaign.id))
    .innerJoin(restaurant, eq(message.restaurantId, restaurant.id))
    .leftJoin(offer, eq(message.offerId, offer.id))
    // Left, because plenty of sends carry no run at all — a welcome offer, a
    // reminder, a review request. It does NOT mean "not a broadcast": a
    // birthday carries a run too, which is why `build` dispatches on the
    // campaign's type rather than on the presence of this one.
    .leftJoin(campaignRun, eq(message.runId, campaignRun.id))
    // Scoped in the query itself, so a message id posted from another
    // restaurant's page matches nothing rather than being looked up and then
    // checked.
    .where(and(eq(message.id, messageId), eq(message.restaurantId, restaurantId)))
    .limit(1);

  if (!row) return { ok: false, reason: 'not-failed' };
  if (row.status !== 'failed') return { ok: false, reason: 'not-failed' };

  const blocked = blockingReason(row);
  if (blocked) return { ok: false, reason: blocked };

  const to = row.channel === 'sms' ? toE164(row.phone) : row.email;
  // `blockingReason` already refused an untextable number, so reaching this is
  // a guest whose phone changed between the page load and the click.
  if (!to) return { ok: false, reason: 'bad-number' };

  // Spent only once a send is genuinely about to be attempted. Consuming it
  // before the checks above would let a row that can never succeed — a dead
  // number, a cancelled broadcast — eat the restaurant's whole daily budget one
  // click at a time and lock out the failures that *are* fixable.
  const perDay = row.channel === 'sms' ? SMS_RETRIES_PER_DAY : EMAIL_RETRIES_PER_DAY;
  if (!(await consumeRateLimit(`retry:${row.channel}:${restaurantId}`, perDay, 86_400))) {
    return { ok: false, reason: 'rate-limited' };
  }

  // A retried text answers to the day's spend ceiling like every other send.
  // The retry cap above bounds *clicks*; the spend budget bounds the *bill*,
  // and a billed path outside it would be a hole in the blast radius the
  // global cap exists to be. It also closes a loop the ceiling itself
  // creates: a welcome text refused on a spent budget is ledgered `failed`
  // for this very worklist, and retrying it must answer to the same budget
  // that refused it — the worklist is how that guest gets their text
  // *tomorrow*, not a bypass for today.
  if (row.channel === 'sms' && !(await consumeSendSmsBudget(restaurantId, { demo: row.isDemo }))) {
    return { ok: false, reason: 'rate-limited' };
  }

  // The claim, and the only thing standing between two clicks and two emails.
  //
  // Status stays `failed` throughout, so nothing else in the system observes
  // this row as available or as in flight — which is exactly why the claim has
  // to re-assert every volatile precondition itself rather than trusting the
  // read above. Several round trips have passed since then, and a cancel, a
  // pause or an unsubscribe in that window leaves no trace on this row for a
  // compare-and-set on `status`/`attempts` to catch.
  const [claimed] = await db
    .update(message)
    .set({ attempts: sql`${message.attempts} + 1` })
    .where(and(...claimGuards(row, restaurantId)))
    .returning({ id: message.id });
  if (!claimed) {
    // The spend tokens bought no send — another admin's click won the row.
    if (row.channel === 'sms') await refundSendSmsBudget(restaurantId);
    return { ok: false, reason: 'already-retrying' };
  }

  // The gifts as real snapshots, in the shape the live sends take — and the
  // guest's pick alone once there is one, so a retried message never offers a
  // gift the guest can no longer take.
  const rendered = {
    ...row,
    offerItems: giftsToShow(parseItems(row.offerItems), row.offerChosenItemId)
  };
  const sent =
    row.channel === 'sms'
      ? fromSms(await sendSms(to, buildSms(rendered, origin)))
      : fromEmail(await sendEmail(to, build(rendered, origin)));

  if (!sent.ok && sent.rateLimited) {
    // Nothing left the building, and the row never moved off `failed`, so there
    // is no status to put back — the neat consequence of never having moved it.
    // The drain needs `releaseClaim` for this case only because its row is
    // `pending`. The SMS spend tokens do go back, though: nothing was billed.
    //
    // The error text still has to be updated, too. It otherwise keeps
    // describing the *original* failure, so an admin reading "hard bounce"
    // would conclude the address is dead when in fact the last attempt never
    // reached the provider at all. `error` means "what happened most recently"
    // everywhere else on this row; this is the one path that used to lie.
    if (row.channel === 'sms') await refundSendSmsBudget(restaurantId);
    await db
      .update(message)
      .set({ error: 'Provider rate limit reached; not sent.' })
      .where(eq(message.id, row.id));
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
    // Twilio's request-level throttle (HTTP 429 / error 20429), surfaced so a
    // throttled retry takes the same no-op path as a throttled email — the
    // error text updated, the row untouched, the spend tokens refunded —
    // instead of writing a transient condition onto the row as its failure.
    rateLimited: Boolean(!r.ok && r.rateLimited)
  };
}

/**
 * Everything the claim UPDATE must be true of, evaluated by the database at the
 * moment it takes the row.
 *
 * `blockingReason` decides whether to *offer* a retry, from a row read several
 * round trips earlier. These are the same conditions re-asserted where they
 * actually matter, so a cancel, a pause or an unsubscribe landing in that gap
 * makes the claim match nothing instead of mailing somebody the system had
 * already decided not to mail. Every value here is a JavaScript constant, so
 * these are parameters rather than correlated columns and none of them can hit
 * the unqualified-column trap `supersededSql` documents.
 *
 * The sibling check is the interesting one: folding it into the claim is what
 * makes it atomic. Checked separately beforehand, two admins retrying two
 * failed welcome rows for one offer would both read "nobody has sent yet",
 * both claim their own row — the compare-and-set only serialises retries of the
 * *same* row — and both send.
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
            // A null offer id matches nothing, which is right: an announcement
            // broadcast has no siblings to be superseded by.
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

/** The joined row `retryMessage` reads, as the builders below need it. */
interface BuildRow {
  kind: string;
  runId: string | null;
  offerId: string | null;
  name: string;
  unsubscribeToken: string;
  /** 'welcome' | 'birthday' | 'broadcast' — what to re-render, see `build`. */
  campaignType: string;
  campaignSubject: string | null;
  campaignBody: string | null;
  campaignSmsBody: string | null;
  /**
   * The gifts on the offer this row was about, snapshotted at issue.
   *
   * Re-rendered from these and never from the templates the drain reads: the
   * drain joins a template because it is *creating* an offer, whereas here the
   * offer exists and its items are what this guest was actually issued.
   * Re-rendering from a template that has since been edited — or retired —
   * would mail them something they were never given.
   */
  offerItems: OfferItemSnapshot[];
  offerToken: string | null;
  restaurantName: string;
  slug: string;
  timezone: string;
  contactEmail: string | null;
  googleReviewUrl: string | null;
  address: string | null;
  logoKey: string | null;
  /** `restaurant.redemption` — the wording of the offer button follows it. */
  redemption: string;
}

/**
 * This row in the shape the review-request templates are built from.
 *
 * Both assertions are `blockingReason`'s: it refuses a review-request row whose
 * restaurant has no review link, and `offerBlocksSend` refuses one whose link
 * was never clicked.
 */
function reviewContext(row: BuildRow, origin: string): ReviewRequestContext {
  return {
    restaurantName: row.restaurantName,
    name: row.name,
    googleReviewUrl: row.googleReviewUrl!,
    unsubscribeToken: row.unsubscribeToken,
    offerToken: row.offerToken!,
    contactEmail: row.contactEmail,
    postalAddress: row.address,
    slug: row.slug,
    logoKey: row.logoKey,
    origin
  };
}

/**
 * Re-renders the email this row was supposed to carry.
 *
 * A broadcast reads its copy straight off the campaign, which is safe because
 * `saveBroadcast` refuses to edit a campaign that is no longer a draft — once a
 * broadcast starts sending its subject and body are frozen, so the ledger row
 * and the campaign cannot disagree.
 *
 * The offer text comes from the offer's own **gifts** (`row.offerItems`),
 * deliberately not from the templates the drain reads. The drain joins a
 * template because it is *creating* an offer; here the offer exists, and its
 * items are the snapshot of what this guest was actually issued. Re-rendering
 * from a template that has since been edited — or retired — would mail them
 * something they were never given.
 */
function build(row: BuildRow, origin: string) {
  const unsubscribeUrl = `${origin}/unsubscribe?token=${row.unsubscribeToken}`;
  const contactEmail = row.contactEmail ?? undefined;
  const postalAddress = row.address ?? undefined;
  const logo = logoUrl(origin, row);

  if (row.kind === 'reminder') {
    return reminderEmail({
      restaurantName: row.restaurantName,
      name: row.name,
      offers: row.offerItems,
      offerUrl: `${origin}/go/${row.offerToken}`,
      redemption: row.redemption,
      unsubscribeUrl,
      contactEmail,
      postalAddress,
      logoUrl: logo
    });
  }

  // blockingReason proved the review link is set.
  if (row.kind === 'review-request') {
    return reviewRequestEmailFor(reviewContext(row, origin));
  }

  // Dispatched on what the campaign *is*, not on whether the row has a run.
  // Automations that fan out carry a run exactly like a broadcast does — the
  // birthday job claims one per day — so `runId` does not identify a broadcast
  // and never did; it only looked that way while broadcasts were the sole
  // thing with runs. Re-rendering a birthday through `broadcastEmail` would
  // mail an empty subject and an empty body, because an automation's copy lives
  // in code and `campaign.subject`/`body` are null for it.
  if (row.campaignType === 'birthday') {
    return birthdayEmail({
      restaurantName: row.restaurantName,
      name: row.name,
      // A birthday present is one present, so its offer carries one gift.
      offerDescription: row.offerItems[0].description,
      promoCode: row.offerItems[0].promoCode,
      offerUrl: `${origin}/go/${row.offerToken}`,
      redemption: row.redemption,
      unsubscribeUrl,
      contactEmail,
      postalAddress,
      logoUrl: logo
    });
  }

  if (row.campaignType === 'broadcast') {
    return broadcastEmail({
      restaurantName: row.restaurantName,
      name: row.name,
      subject: row.campaignSubject ?? '',
      body: row.campaignBody ?? '',
      unsubscribeUrl,
      contactEmail,
      postalAddress,
      logoUrl: logo,
      offer: row.offerId
        ? {
            // A broadcast attaches one template, so likewise one gift.
            description: row.offerItems[0].description,
            promoCode: row.offerItems[0].promoCode,
            url: `${origin}/go/${row.offerToken}`,
            redemption: row.redemption
          }
        : undefined
    });
  }

  return welcomeOfferEmail({
    restaurantName: row.restaurantName,
    name: row.name,
    offers: row.offerItems,
    offerUrl: `${origin}/go/${row.offerToken}`,
    redemption: row.redemption,
    unsubscribeUrl,
    contactEmail,
    postalAddress,
    logoUrl: logo
  });
}

/**
 * The SMS counterpart, dispatched on the same question `build` asks: what the
 * campaign *is*.
 *
 * It was one shape while the welcome offer was the only thing that texted.
 * Every stage texts now, and re-rendering any of them through `welcomeOfferSms`
 * would send a guest the wrong message entirely — a review request as a fresh
 * offer, or a broadcast carrying a code from an offer they were never sent.
 *
 * Ordered like `build`: the stage (`kind`) decides first, because a reminder is
 * a reminder whichever campaign issued the offer, and only then the campaign's
 * own type.
 */
function buildSms(row: BuildRow, origin: string) {
  if (row.kind === 'reminder') {
    return reminderSms({
      restaurantName: row.restaurantName,
      ...smsOfferText(row.offerItems),
      offerUrl: `${origin}/go/${row.offerToken}`
    });
  }

  if (row.kind === 'review-request') {
    return reviewRequestSmsFor(reviewContext(row, origin));
  }

  if (row.campaignType === 'birthday') {
    return birthdaySms({
      restaurantName: row.restaurantName,
      name: row.name,
      offerDescription: row.offerItems[0].description,
      promoCode: row.offerItems[0].promoCode,
      offerUrl: `${origin}/go/${row.offerToken}`
    });
  }

  if (row.campaignType === 'broadcast') {
    return broadcastSms({
      restaurantName: row.restaurantName,
      body: row.campaignSmsBody ?? '',
      offer: row.offerId
        ? { promoCode: row.offerItems[0].promoCode, url: `${origin}/go/${row.offerToken}` }
        : undefined
    });
  }

  return welcomeOfferSms({
    restaurantName: row.restaurantName,
    ...smsOfferText(row.offerItems),
    offerUrl: `${origin}/go/${row.offerToken}`
  });
}
