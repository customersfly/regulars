import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { sendsEmail, sendsSms } from '$lib/sms';
import { db } from './db';
import { customer, offer } from './db/schema';

/**
 * Who may receive an automated message, and when.
 *
 * These rules were written inline in the signup action, which was fine while
 * signup was the only thing that sent. The scheduled sequence sends the same
 * kinds of mail on the same terms, and two copies of "is this guest allowed to
 * hear from us?" is exactly the sort of thing that drifts apart quietly.
 *
 * The rules exist in two languages — a row form for code holding a customer,
 * and a SQL form for the queries that select one — and both live here so the
 * *predicate* is written once per language rather than once per job. Six
 * hand-spelled copies of "sms-eligible" across the send paths is how one job
 * ends up texting a guest the others consider opted out.
 *
 * Structurally typed rather than importing `Restaurant` from demo.ts, which
 * would put this module in that file's import cycle.
 */

/**
 * A paused restaurant records signups, consent and offers as normal but sends
 * nothing at all. That is what pausing is for: a client who has stopped paying
 * should not still be generating mail in their name.
 */
export function isPaused(rest: { pausedAt: Date | null }): boolean {
  return rest.pausedAt !== null;
}

/**
 * Whether an automated *email* may go to this guest.
 *
 * Deliberately says nothing about SMS: the two channels opt out independently
 * through their own native mechanisms (decisions.md, "Email and SMS opt out independently"), so a text is governed
 * by `smsOptedOutAt` and Twilio's own block list, never by this.
 */
export function canEmail(
  rest: { pausedAt: Date | null },
  cust: { emailOptedOutAt: Date | null }
): boolean {
  return !isPaused(rest) && emailEligibleRow(cust);
}

/**
 * The customer half of `canEmail`, for callers that answer the pause
 * separately — the fan-out engine's mid-batch re-check holds the customer row
 * but leaves the restaurant's pause to `stillRunning`.
 */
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
 * Reachable on at least one of the channels this send uses.
 *
 * The two channels ask opposite questions — email is opt-out, SMS is opt-in —
 * and joining them with OR rather than AND is the whole point: a guest who
 * unsubscribed from email but holds SMS consent is a recipient of an SMS
 * send, and an unconditional `emailOptedOutAt is null` would have made them
 * invisible to it.
 *
 * Reachability alone, deliberately. Whether the *number* is dialable is the
 * sender's problem — `toE164` is not something SQL can run — so a guest with a
 * consented but unusable number is still in the audience and gets a `skipped`
 * row rather than silently shrinking the denominator.
 */
export function reachableOn(channels: string) {
  const arms = [
    sendsEmail(channels) ? emailEligible() : undefined,
    sendsSms(channels) ? smsEligible() : undefined
  ].filter(Boolean);
  return arms.length > 1 ? or(...arms) : arms[0];
}

/**
 * Caches Twilio's own opt-out on the customer, guarded on `isNull` so a
 * concurrent send cannot clobber the first stamp.
 *
 * The column is a cache of Twilio's block list, never the authority
 * (decisions.md §2) — its whole job is letting later sends skip a call that
 * would come back 21610 anyway. Every path that learns of a 21610 records it
 * through this one function, so the stamp can never mean different things
 * depending on which send discovered the STOP.
 */
export async function cacheSmsOptOut(customerId: string): Promise<void> {
  await db
    .update(customer)
    .set({ smsOptedOutAt: new Date() })
    .where(and(eq(customer.id, customerId), isNull(customer.smsOptedOutAt)));
}

/**
 * Whether an automated *text* may go to this guest.
 *
 * The counterpart to `canEmail`, and asymmetric with it on purpose: email is
 * opt-out (consent is implied by signing up, `emailConsentAt` is notNull), while
 * SMS is opt-in — a guest who never ticked the box has `smsConsentAt` null and
 * must not be texted. Twilio's own block list is still the authority on STOP;
 * `smsOptedOutAt` is our cache of it.
 */
export function canSms(
  rest: { pausedAt: Date | null },
  cust: { smsConsentAt: Date | null; smsOptedOutAt: Date | null }
): boolean {
  return !isPaused(rest) && smsEligibleRow(cust);
}

/**
 * Which channels a campaign sends on — `sendsEmail`/`sendsSms` — re-exported
 * from `$lib/sms`, where they moved so the browser-side composer can share
 * them (a component cannot import `$lib/server`, and its private copies were
 * a drift waiting to happen). Server code keeps importing them from here:
 * this module stays the one address for every eligibility rule.
 *
 * Per-campaign, not per-restaurant. Whether *this guest* can be reached on a
 * channel is `canEmail`/`canSms` above, and both questions have to say yes.
 */
export { sendsEmail, sendsSms };

/**
 * A review request also needs somewhere to send the guest. `googleReviewUrl`
 * is nullable and a restaurant without one simply has no review to ask for —
 * not an error, just nothing to do.
 */
export function canRequestReview(rest: {
  pausedAt: Date | null;
  googleReviewUrl: string | null;
}): boolean {
  return !isPaused(rest) && Boolean(rest.googleReviewUrl);
}

/** Why an offer's own state disqualifies a send. Null means it doesn't. */
export type OfferBlock = 'offer-clicked' | 'offer-redeemed' | 'offer-not-clicked';

/**
 * Whether the offer still deserves this stage.
 *
 * The one rule, in one place, and it turns on the guest's first engagement —
 * either of the two signals the offer page records: the tap on the online
 * door (`clickedAt`) or the in-store redemption (`redeemedAt`). A reminder is
 * for a guest who has done neither, so either kills it; a review request is
 * the mirror image and needs one of them to have happened. The welcome send
 * behaves like the reminder: a guest who already used their gift does not
 * need it resent. The two blocks are distinct so the admin retry page can say
 * *which* thing the guest did.
 *
 * Both callers need this and neither can share the other's query: the cron
 * re-reads the offer mid-batch because rows go stale between the select and the
 * send, while the admin retry already holds a freshly joined row. Sharing the
 * *predicate* rather than the query is what keeps them from drifting — the same
 * reason `canEmail` above exists at all. The three SQL fragments below are the
 * same rule for the selects, so a query and this function cannot disagree
 * about what "engaged" means.
 */
export function offerBlocksSend(
  kind: string,
  offer: { clickedAt: Date | null; redeemedAt: Date | null }
): OfferBlock | null {
  if (kind === 'review-request') {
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

/** The review request's side: at least one has. Matches `offer_engaged_idx`. */
export function engaged() {
  return or(isNotNull(offer.clickedAt), isNotNull(offer.redeemedAt));
}

/**
 * When the guest first engaged — the earlier of the two stamps, which
 * `least()` gives since it skips nulls. Immutable once either is set, so a
 * click on day one followed by a redemption on day five anchors the review
 * window on day one and never re-opens it. Null only when `unengaged()`.
 * The same expression `offer_engaged_idx` is built on.
 */
export function engagedAt() {
  return sql<Date | null>`least(${offer.clickedAt}, ${offer.redeemedAt})`;
}
