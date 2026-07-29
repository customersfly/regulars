import { isAdmin } from './auth';

/**
 * Sanitizes a `?redirect=` value before we send a browser to it. Only
 * same-origin absolute paths are allowed: anything protocol-relative ("//evil")
 * or backslash-prefixed (which some browsers normalize to "//") would turn our
 * login page into an open redirect. Returns null when the target isn't safe, so
 * callers fall back to their own default.
 */
export function safeRedirect(target: string | null | undefined): string | null {
  if (!target || !target.startsWith('/')) return null;
  if (target.startsWith('//') || target.startsWith('/\\')) return null;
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
 * Pass a URL only from a `load`, where it is the page the browser is actually
 * on. Inside a form action it is not: submitting to `action="?/redeem"`
 * replaces the whole query string, so `event.url` there is `/redeem?/redeem`
 * with the real parameters gone. Actions should pass the path they want to
 * come back to as a string.
 */
export function loginUrlFor(target: URL | string): string {
  const path = typeof target === 'string' ? target : `${target.pathname}${target.search}`;
  return path === '/' ? '/login' : `/login?redirect=${encodeURIComponent(path)}`;
}
