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
