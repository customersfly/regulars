import { isAdmin } from './auth';

// A throwaway base for parsing candidate targets. Only its origin matters:
// a target that stays on this origin under a real URL parser stays on ours.
const PARSE_BASE = new URL('https://safe-redirect.invalid');

/**
 * Sanitizes a `?redirect=` value before we send a browser to it. Only
 * same-origin absolute paths are allowed: anything protocol-relative ("//evil")
 * or backslash-prefixed (which some browsers normalize to "//") would turn our
 * login page into an open redirect. Returns null when the target isn't safe, so
 * callers fall back to their own default.
 *
 * The prefix checks alone are not enough, because browsers do not read the
 * string the way `startsWith` does: the WHATWG parser deletes tabs and
 * newlines before parsing, so "/\t/evil.example" — which starts with neither
 * "//" nor "/\" — is resolved as "//evil.example". A tab also survives in a
 * Location header. So the final say goes to the parser itself: resolve the
 * target against a fixed base and require it to still be on that base's
 * origin.
 */
export function safeRedirect(target: string | null | undefined): string | null {
  if (!target || !target.startsWith('/')) return null;
  if (target.startsWith('//') || target.startsWith('/\\')) return null;
  let parsed: URL;
  try {
    parsed = new URL(target, PARSE_BASE);
  } catch {
    return null;
  }
  if (parsed.origin !== PARSE_BASE.origin) return null;
  return target;
}

/** The path to send someone to after signing in, given their role. */
export function landingPath(user: { role?: string | null } | undefined): string {
  if (isAdmin(user)) return '/admin';
  // An owner signs in to look at their numbers. `/dashboard` works out which
  // restaurant — straight through when there is one, a chooser when there are
  // several, and a plain 403 when there are none. That decision needs a query,
  // so it belongs there rather than in a pure function over the session.
  // Staff keep /account, which is where their "Redeem an offer" link lives.
  if (user?.role === 'owner') return '/dashboard';
  return '/account';
}

/**
 * Builds the login URL that returns to `target` once signed in.
 *
 * A URL is fine from a `load`, and tolerable from the hook guards, which see
 * form-action POSTs too: submitting to `action="?/redeem"` puts the action
 * marker in the query string, and sending someone back to `/redeem?/redeem`
 * after login would wear that marker as an ordinary GET query. Marker keys
 * (they start with `/`) are stripped here; any other parameter is kept.
 * Inside a form action itself still pass a string — the submission replaced
 * the query, so the page's real parameters are already gone from `event.url`
 * and stripping cannot bring them back.
 */
export function loginUrlFor(target: URL | string): string {
  const path = typeof target === 'string' ? target : pageHref(target);
  return path === '/' ? '/login' : `/login?redirect=${encodeURIComponent(path)}`;
}

/** The path-and-query worth returning to, with any action marker removed. */
function pageHref(url: URL): string {
  const params = new URLSearchParams(url.search);
  for (const key of [...params.keys()]) {
    if (key.startsWith('/')) params.delete(key);
  }
  const search = params.toString();
  return search ? `${url.pathname}?${search}` : url.pathname;
}
