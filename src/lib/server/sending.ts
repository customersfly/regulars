import {
  and,
  eq,
  inArray,
  isNull,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { sendsEmail, sendsSms } from '#lib/sms.js';
import { db } from './db';
import { campaign, customer, message, offer, restaurant } from './db/schema';
import type { Channel } from './delivery';
import { isEmailConfigured } from './email/resend';
import { isSmsConfigured } from './sms/twilio';
import { usedWhere } from './use-rule';

/**
 * Who may receive an automated message. A rule a job applies to a selected
 * row has its SQL form here too, so a job and a query cannot disagree. The row
 * forms are structurally typed, so a caller passes only the columns it selected.
 */

/** A paused restaurant records signups and offers as normal but sends nothing. */
export function isPaused(rest: { pausedAt: Date | null }): boolean {
  return rest.pausedAt !== null;
}

/** Whether an automated email may go to this guest. Says nothing about SMS: the channels opt out independently. */
export function canEmail(
  rest: { pausedAt: Date | null },
  cust: { emailOptedOutAt: Date | null }
): boolean {
  return !isPaused(rest) && emailEligibleRow(cust);
}

/** Whether an automated text may go to this guest. Email is opt-out; SMS is opt-in. */
export function canSms(
  rest: { pausedAt: Date | null },
  cust: { smsConsentAt: Date | null; smsOptedOutAt: Date | null }
): boolean {
  return !isPaused(rest) && smsEligibleRow(cust);
}

/** The customer half of `canEmail`, for callers that answer the pause separately. */
export function emailEligibleRow(cust: { emailOptedOutAt: Date | null }): boolean {
  return cust.emailOptedOutAt === null;
}

/** The customer half of `canSms`, on the same terms as `emailEligibleRow`. */
export function smsEligibleRow(cust: {
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
}): boolean {
  return cust.smsConsentAt !== null && cust.smsOptedOutAt === null;
}

/** `emailEligibleRow`, as a `where` fragment over the `customer` table. */
export function emailEligible(): SQL {
  return isNull(customer.emailOptedOutAt);
}

/** `smsEligibleRow`, as a `where` fragment over the `customer` table. */
export function smsEligible(): SQL {
  return sql`(${customer.smsConsentAt} is not null and ${customer.smsOptedOutAt} is null)`;
}

/**
 * Reachable on at least one of the channels this send uses. OR, not AND: a guest
 * who unsubscribed from email but holds SMS consent is a recipient of an SMS send.
 * Whether the number is dialable is the sender's problem; an unusable one gets a
 * `skipped` row rather than shrinking the denominator.
 */
export function reachableOn(channels: string) {
  return or(
    sendsEmail(channels) ? emailEligible() : undefined,
    sendsSms(channels) ? smsEligible() : undefined
  );
}

/**
 * The channels a sender can still send on: false drops one outright, SQL keeps
 * it for the rows it matches (a pass whose texts ran out at some restaurants).
 */
export interface OpenChannels {
  email: boolean;
  sms: boolean | SQL;
}

/** Every channel, for a count of what is owed rather than of what can go now. */
const EVERY_CHANNEL: OpenChannels = { email: true, sms: true };

/** The channels this deployment has a provider for. */
export function configuredChannels(): OpenChannels {
  return { email: isEmailConfigured(), sms: isSmsConfigured() };
}

/**
 * Still owed this message on `channel`: the send uses the channel, the guest
 * takes it there, and `notReached` (the caller's "no row on this channel yet")
 * holds. `channels` is a campaign's value, or its column for a query spanning
 * campaigns. Needs `customer` in scope.
 */
function owedVia(
  channel: Channel,
  channels: string | SQLWrapper,
  notReached: (channel: Channel) => SQL
): SQL {
  const eligible = channel === 'email' ? emailEligible() : smsEligible();
  if (typeof channels === 'string') {
    const sends = channel === 'email' ? sendsEmail(channels) : sendsSms(channels);
    return sends ? sql`(${eligible} and ${notReached(channel)})` : sql`false`;
  }
  // 'sms' is a legal value of the column, so the email arm consults it too.
  const sends = inArray(channels, [channel, 'both']);
  return sql`(${sends} and ${eligible} and ${notReached(channel)})`;
}

/**
 * Owed on some channel that is `open`. Some, not all: a guest whose email went
 * out is still owed their text. A closed channel's rows are left out, or they
 * win every age-ordered page and hold it against everything behind them.
 */
export function owedOn(
  channels: string | SQLWrapper,
  notReached: (channel: Channel) => SQL,
  open: OpenChannels = EVERY_CHANNEL
): SQL {
  const arms: SQL[] = [];
  if (open.email) arms.push(owedVia('email', channels, notReached));
  if (open.sms === true) arms.push(owedVia('sms', channels, notReached));
  else if (open.sms) arms.push(sql`(${owedVia('sms', channels, notReached)} and ${open.sms})`);
  // No channel at all is nothing owed, not everything.
  return arms.length > 0 ? sql`(${sql.join(arms, sql` or `)})` : sql`false`;
}

/** Which channels each selected guest is owed on, as columns: `owedOn`'s arms, one by one. */
export function owedColumns(channels: string | SQLWrapper, notReached: (channel: Channel) => SQL) {
  return {
    owesEmail: sql<boolean>`${owedVia('email', channels, notReached)}`,
    owesSms: sql<boolean>`${owedVia('sms', channels, notReached)}`
  };
}

/** The guest in scope has no row on this channel in run `runId` (a value, or a column). */
export function notSentInRun(runId: string | SQLWrapper) {
  return (channel: Channel) =>
    notExists(
      db
        .select({ one: sql`1` })
        .from(message)
        .where(
          and(
            eq(message.runId, runId),
            eq(message.customerId, customer.id),
            eq(message.channel, channel)
          )
        )
    );
}

/** Re-exported from `#lib/sms.js` (shared with the browser composer) so server code has one address for eligibility. */
export { sendsEmail, sendsSms };

/** A restaurant without a `googleReviewUrl` has no review to ask for. */
export function canRequestReview(rest: {
  pausedAt: Date | null;
  googleReviewUrl: string | null;
}): boolean {
  return !isPaused(rest) && Boolean(rest.googleReviewUrl);
}

/** Why an offer's own state disqualifies a send. Null means it doesn't. */
export type OfferBlock = 'offer-clicked' | 'offer-redeemed' | 'offer-not-clicked';

/** The stages that follow a visit rather than chase one. */
const followsUse = (kind: string) => kind === 'review-request' || kind === 'referral-invite';

/**
 * Whether the offer still deserves this message. A reminder (and a welcome or
 * broadcast resend) needs neither door used; a review request or an invite
 * needs one. Clicked and redeemed are distinct blocks so the admin retry page
 * can say which the guest did. `offerAwaits` is the same rule in SQL.
 */
export function offerBlocksSend(
  kind: string,
  stamps: { clickedAt: Date | null; redeemedAt: Date | null }
): OfferBlock | null {
  if (followsUse(kind)) {
    return stamps.clickedAt === null && stamps.redeemedAt === null ? 'offer-not-clicked' : null;
  }
  if (stamps.clickedAt !== null) return 'offer-clicked';
  if (stamps.redeemedAt !== null) return 'offer-redeemed';
  return null;
}

/** `offerBlocksSend(kind, …) === null`, as a `where` fragment over `offer`. */
export function offerAwaits(kind: string): SQL {
  if (followsUse(kind)) return usedWhere('both');
  return sql`(${offer.clickedAt} is null and ${offer.redeemedAt} is null)`;
}

/**
 * The restaurant's referral campaign, joined beside the campaign that issued the
 * offer. A LEFT JOIN: most selects must still see a restaurant that has none.
 * `campaign_referral_uq` allows one row, so the join cannot fan a page out.
 */
export const referralCampaign = alias(campaign, 'referral_campaign');

export function referralJoin() {
  return and(
    eq(referralCampaign.restaurantId, restaurant.id),
    eq(referralCampaign.type, 'referral')
  );
}

/** Row form of `inReferralProgramme`, off the joined programme's status: null when there is none. */
export function inReferralProgrammeRow(
  programmeStatus: string | null,
  cust: { partnerId: string | null }
): boolean {
  return programmeStatus === 'active' && cust.partnerId === null;
}

/**
 * The programme is on and this guest joined at the restaurant itself (a friend's
 * link counts; a partner's code does not). `coalesce` so a LEFT JOIN miss reads
 * false, not NULL. Needs `referralCampaign` joined through `referralJoin`.
 */
export function inReferralProgramme() {
  return and(
    sql<boolean>`coalesce(${referralCampaign.status} = 'active', false)`,
    isNull(customer.partnerId)
  );
}
