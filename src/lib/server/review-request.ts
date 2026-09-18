/**
 * The arguments a review-request message is built from, in one place: the
 * email carries the raw `googleReviewUrl`, the text carries our `/review/{token}`
 * redirect, never that URL (a Google URL does not fit a segment). Two
 * functions so callers build lazily, after claiming the channel.
 */
import type { EmailMessage } from './email/resend';
import { reviewRequestEmail } from './email/templates/review-request';
import { logoUrl } from './logos';
import type { SmsMessage } from './sms/twilio';
import { reviewRequestSms } from './sms/templates/review-request';

export interface ReviewRequestContext {
  restaurantName: string;
  name: string;
  /** Callers prove this is set before they get here; a request with nowhere to send is a send to skip. */
  googleReviewUrl: string;
  unsubscribeToken: string;
  offerToken: string;
  contactEmail: string | null;
  postalAddress: string | null;
  /** `restaurant.slug` and `.logoKey`: the email's `<img>` is `/{slug}/logo`, when there is one. */
  slug: string;
  logoKey: string | null;
  /** `restaurant.accent`: the ink the email is printed in. Null is the house amber. */
  accent: string | null;
  origin: string;
}

export function reviewRequestEmailFor(ctx: ReviewRequestContext): EmailMessage {
  return reviewRequestEmail({
    restaurantName: ctx.restaurantName,
    name: ctx.name,
    reviewUrl: ctx.googleReviewUrl,
    unsubscribeUrl: `${ctx.origin}/unsubscribe?token=${ctx.unsubscribeToken}`,
    contactEmail: ctx.contactEmail ?? undefined,
    postalAddress: ctx.postalAddress ?? undefined,
    logoUrl: logoUrl(ctx.origin, ctx),
    accent: ctx.accent
  });
}

export function reviewRequestSmsFor(ctx: ReviewRequestContext): SmsMessage {
  return reviewRequestSms({
    restaurantName: ctx.restaurantName,
    reviewUrl: `${ctx.origin}/review/${ctx.offerToken}`
  });
}
