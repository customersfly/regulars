import { isAdmin } from './auth';

// A throwaway base for parsing candidate targets; only its origin matters.
const PARSE_BASE = new URL('https://safe-redirect.invalid');

/**
 * Sanitizes a `?redirect=` value: same-origin absolute paths only, else null.
 * The prefix checks are not enough on their own: the WHATWG parser strips tabs
 * and newlines first, so "/\t/evil.example" resolves as "//evil.example". The
 * parser itself has the final say.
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
  // `/dashboard` works out which restaurant; that needs a query, so it belongs there.
  return '/dashboard';
}

/**
 * Builds the login URL that returns to `target` once signed in. Form-action
 * marker keys (`?/redeem`) are stripped from a URL. Inside a form action pass a
 * string: the submission already replaced the page's real query.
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
