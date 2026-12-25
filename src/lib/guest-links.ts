// Every link a guest is sent, spelled once. Shared with the browser (the offer page builds a
// referral link on its own origin), so it imports nothing from the server. A page passes its own
// origin, so a preview's links point at that preview; a scheduled job passes `ORIGIN`.

/** `/{slug}/vip`: the signup page its QR code, its partners' codes and referral links open. */
export function signupPath(slug: string): string {
  return `/${slug}/vip`;
}

export function signupUrl(origin: string, slug: string): string {
  return `${origin}${signupPath(slug)}`;
}

/** `/go/{token}`: the offer page. The token is the guest's only credential for the gift. */
export function offerPath(token: string): string {
  return `/go/${encodeURIComponent(token)}`;
}

export function offerUrl(origin: string, token: string): string {
  return `${origin}${offerPath(token)}`;
}

/** A made-up token as long as a real one, so a sample text on a page is as long as the sent one. */
export const SAMPLE_OFFER_TOKEN = 'K3xQ8vLmR7tYp2WcZ9nBd4HsJ6fGqA1e';

/**
 * `/review/{token}`: the review request text's short link, redirecting to the restaurant's
 * Google review page. Short for the SMS budget; the email links to Google directly.
 */
export function reviewPath(token: string): string {
  return `/review/${encodeURIComponent(token)}`;
}

export function reviewUrl(origin: string, token: string): string {
  return `${origin}${reviewPath(token)}`;
}

/** `/r/{code}`: the link a guest shares. Short because it has to fit a text. */
export function referralUrl(origin: string, code: string): string {
  return `${origin}/r/${encodeURIComponent(code)}`;
}

/** `/unsubscribe`: the confirmation every marketing email links to. */
export const UNSUBSCRIBE_PATH = '/unsubscribe';

export function unsubscribeUrl(origin: string, token: string): string {
  return `${origin}${UNSUBSCRIBE_PATH}?token=${encodeURIComponent(token)}`;
}

/** The tokenised way back onto the email list. */
export function resubscribePath(token: string): string {
  return `/resubscribe?token=${encodeURIComponent(token)}`;
}

export function resubscribeUrl(origin: string, token: string): string {
  return `${origin}${resubscribePath(token)}`;
}

/**
 * `/{slug}/logo`: the logo an email loads. A stable address rather than the R2 key, because a
 * sent email outlives the object behind it. Undefined without a logo (the monogram shows).
 */
export function logoUrl(
  origin: string,
  restaurant: { slug: string; logoKey: string | null },
): string | undefined {
  return restaurant.logoKey ? `${origin}/${restaurant.slug}/logo` : undefined;
}
