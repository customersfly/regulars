/**
 * The arguments a review-request message is built from, in one place.
 *
 * Three callers now render this stage — the hourly backstop in `sequence.ts`,
 * the inline send at redemption, and the admin retry worklist — and each holds
 * the guest's row in a different shape. What they must not each decide for
 * themselves is the pair of rules below, which are not symmetric and look
 * arbitrary from either side alone:
 *
 * - the **email** carries the restaurant's raw `googleReviewUrl`;
 * - the **text** carries our own `/review/{token}` redirect, never that URL.
 *
 * A Google review URL is routinely over ninety characters and cannot be
 * trimmed, so a text built from one has no room left for a sentence — see
 * decisions.md §24 and `/review/[token]`. Written out at each call site, that
 * rule was already duplicated with near-identical comments, which is exactly
 * how a third caller ends up texting a link that does not fit.
 *
 * Two functions rather than one returning both: the callers build lazily, after
 * claiming the channel they are about to send on, and rendering the text
 * speculatively would emit its over-budget warning for messages nobody sends.
 */
import type { EmailMessage } from './email/resend';
import { reviewRequestEmail } from './email/templates/review-request';
import { logoUrl } from './logos';
import type { SmsMessage } from './sms/twilio';
import { reviewRequestSms } from './sms/templates/review-request';

export interface ReviewRequestContext {
  restaurantName: string;
  firstName: string;
  /**
   * The restaurant's own review link. Callers prove this is set before they get
   * here — `canRequestReview` for the two send paths, `blockingReason` for the
   * retry worklist — because a review request with nowhere to send is not a
   * message to render, it is a send to skip.
   */
  googleReviewUrl: string;
  unsubscribeToken: string;
  offerToken: string;
  contactEmail: string | null;
  postalAddress: string | null;
  /** `restaurant.slug` and `.logoKey`: the email's `<img>` is `/{slug}/logo`, when there is one. */
  slug: string;
  logoKey: string | null;
  origin: string;
}

export function reviewRequestEmailFor(ctx: ReviewRequestContext): EmailMessage {
  return reviewRequestEmail({
    restaurantName: ctx.restaurantName,
    firstName: ctx.firstName,
    reviewUrl: ctx.googleReviewUrl,
    unsubscribeUrl: `${ctx.origin}/unsubscribe?token=${ctx.unsubscribeToken}`,
    contactEmail: ctx.contactEmail ?? undefined,
    postalAddress: ctx.postalAddress ?? undefined,
    logoUrl: logoUrl(ctx.origin, ctx)
  });
}

export function reviewRequestSmsFor(ctx: ReviewRequestContext): SmsMessage {
  return reviewRequestSms({
    restaurantName: ctx.restaurantName,
    reviewUrl: `${ctx.origin}/review/${ctx.offerToken}`
  });
}
