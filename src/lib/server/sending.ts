/**
 * Who may receive an automated message, and when.
 *
 * These rules were written inline in the signup action, which was fine while
 * signup was the only thing that sent. The scheduled sequence sends the same
 * kinds of mail on the same terms, and two copies of "is this guest allowed to
 * hear from us?" is exactly the sort of thing that drifts apart quietly.
 *
 * Structurally typed rather than importing `Restaurant` from demo.ts, which
 * would put this module in that file's import cycle — the same reason
 * `offerExpiry` in offers.ts takes a shape instead of a row.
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
  return !isPaused(rest) && cust.emailOptedOutAt === null;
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
  return !isPaused(rest) && cust.smsConsentAt !== null && cust.smsOptedOutAt === null;
}

/**
 * Which channels a campaign sends on — the `campaign.channels` column, read.
 *
 * Two named predicates rather than string comparisons at each call site: 'both'
 * means "email *and* sms", so every reader has to remember to test two values,
 * and the one that forgets sends nothing to half its list without failing.
 *
 * Per-campaign, not per-restaurant. Whether *this guest* can be reached on a
 * channel is `canEmail`/`canSms` above, and both questions have to say yes.
 */
export function sendsEmail(channels: string): boolean {
  return channels === 'email' || channels === 'both';
}

/** Whether this campaign texts at all. See `sendsEmail`. */
export function sendsSms(channels: string): boolean {
  return channels === 'sms' || channels === 'both';
}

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
export type OfferBlock = 'offer-redeemed' | 'offer-expired' | 'offer-not-redeemed';

/**
 * Whether the offer still deserves this stage.
 *
 * The one rule, in one place. A reminder is for an offer the guest still holds,
 * so a redemption or an expiry kills it; a review request is the mirror image
 * and needs the visit to have happened. The welcome send behaves like the
 * reminder — mailing a dead code helps nobody.
 *
 * Both callers need this and neither can share the other's query: the cron
 * re-reads the offer mid-batch because rows go stale between the select and the
 * send, while the admin retry already holds a freshly joined row. Sharing the
 * *predicate* rather than the query is what keeps them from drifting — the same
 * reason `canEmail` above exists at all.
 */
export function offerBlocksSend(
  kind: string,
  offer: { redeemedAt: Date | null; expiresAt: Date },
  now: Date
): OfferBlock | null {
  if (kind === 'review-request') {
    return offer.redeemedAt === null ? 'offer-not-redeemed' : null;
  }
  if (offer.redeemedAt !== null) return 'offer-redeemed';
  return offer.expiresAt <= now ? 'offer-expired' : null;
}
