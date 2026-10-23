// Every link a guest is sent, spelled once. Shared with the browser: the offer
// page's share button builds a referral link on the guest's own origin.
// Framework-free; this module must never import from `#lib/server`.

/**
 * `/{slug}/vip`: a restaurant's signup page, which its QR code, its partners'
 * codes and its guests' referral links all open.
 */
export function signupPath(slug: string): string {
  return `/${slug}/vip`;
}

/** On the request's origin, never `SITE_URL`: a code made on a preview has to point at it. */
export function signupUrl(origin: string, slug: string): string {
  return `${origin}${signupPath(slug)}`;
}

/** `/go/{token}`: the offer page. The token is the credential to spend the gift. */
export function offerPath(token: string): string {
  return `/go/${encodeURIComponent(token)}`;
}

export function offerUrl(origin: string, token: string): string {
  return `${origin}${offerPath(token)}`;
}

/**
 * `/review/{token}`: the review request's short link, which redirects to the
 * restaurant's Google review page. Short for the SMS budget; the email links
 * to Google directly. See docs/decisions.md, "The review request text goes
 * through `/review/{token}`".
 */
export function reviewPath(token: string): string {
  return `/review/${encodeURIComponent(token)}`;
}

export function reviewUrl(origin: string, token: string): string {
  return `${origin}${reviewPath(token)}`;
}

/** `/r/{code}`: the link a guest shares. Short because it has to fit a text. */
export function referralPath(code: string): string {
  return `/r/${encodeURIComponent(code)}`;
}

/** The link on a given origin: the request's for a message, the page's own in the browser. */
export function referralUrl(origin: string, code: string): string {
  return `${origin}${referralPath(code)}`;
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
