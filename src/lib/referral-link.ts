// The one place a referral link is spelled, shared with the browser: the
// offer page's share button builds it on the guest's own origin. Framework-free;
// this module must never import from `$lib/server`.

/** `/r/{code}`: the link a guest shares. Short because it has to fit a text. */
export function referralPath(code: string): string {
  return `/r/${encodeURIComponent(code)}`;
}

/** The link on a given origin: the request's for a message, the page's own in the browser. */
export function referralUrl(origin: string, code: string): string {
  return `${origin}${referralPath(code)}`;
}
