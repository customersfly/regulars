import { and, eq, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { sendsEmail, sendsSms } from '$lib/sms';
import { db } from './db';
import { campaign, customer, offer, restaurant } from './db/schema';
import type { Channel } from './ledger';

/**
 * Who may receive an automated message. Each rule exists in a row form and a
 * SQL form, both here, so a job and a query cannot disagree. The row forms are
 * structurally typed, so a caller passes only the columns it selected.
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
export function emailEligible() {
  return isNull(customer.emailOptedOutAt);
}

/** `smsEligibleRow`, as a `where` fragment over the `customer` table. */
export function smsEligible() {
  return and(isNotNull(customer.smsConsentAt), isNull(customer.smsOptedOutAt));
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
 * Still owed on some channel of this send: eligible there, and `noRowOn` (the
 * caller's "not reached on this channel yet") holds for it. Some channel, not
 * all: a guest whose email went out is still owed their text.
 */
export function owedOn(channels: string, noRowOn: (channel: Channel) => SQL) {
  return or(
    sendsEmail(channels) ? and(emailEligible(), noRowOn('email')) : undefined,
    sendsSms(channels) ? and(smsEligible(), noRowOn('sms')) : undefined
  );
}

/**
 * Caches Twilio's own opt-out on the customer, guarded on `isNull` so a concurrent
 * send cannot clobber the first stamp. The column is a cache of Twilio's block
 * list, never the authority; every path that learns of a 21610 records it here.
 */
export async function cacheSmsOptOut(customerId: string): Promise<void> {
  await db
    .update(customer)
    .set({ smsOptedOutAt: new Date() })
    .where(and(eq(customer.id, customerId), isNull(customer.smsOptedOutAt)));
}

/** Re-exported from `$lib/sms` (shared with the browser composer) so server code has one address for eligibility. */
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

/**
 * Whether the offer still deserves this stage. A reminder (and a welcome resend)
 * needs neither engagement signal; a review request or a referral invite needs
 * one. Clicked and redeemed are distinct blocks so the admin retry page can say
 * which thing the guest did. The SQL fragments below are the same rule for the
 * selects.
 */
export function offerBlocksSend(
  kind: string,
  offer: { clickedAt: Date | null; redeemedAt: Date | null }
): OfferBlock | null {
  if (kind === 'review-request' || kind === 'referral-invite') {
    return offer.clickedAt === null && offer.redeemedAt === null ? 'offer-not-clicked' : null;
  }
  if (offer.clickedAt !== null) return 'offer-clicked';
  if (offer.redeemedAt !== null) return 'offer-redeemed';
  return null;
}

/** The reminder's side of the rule: neither signal has happened. */
export function unengaged() {
  return and(isNull(offer.clickedAt), isNull(offer.redeemedAt));
}

/** The review request's and the invite's side: at least one has. Matches `offer_engaged_idx`. */
export function engaged() {
  return or(isNotNull(offer.clickedAt), isNotNull(offer.redeemedAt));
}

/**
 * When the guest first engaged: `least()` skips nulls, and is immutable once
 * either stamp is set. The same expression `offer_engaged_idx` is built on.
 */
export function engagedAt() {
  return sql<Date | null>`least(${offer.clickedAt}, ${offer.redeemedAt})`;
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
