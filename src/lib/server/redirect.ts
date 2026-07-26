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
  return user?.role === 'admin' ? '/admin' : '/account';
}

/** Builds the login URL that returns to `event.url` once signed in. */
export function loginUrlFor(url: URL): string {
  const target = `${url.pathname}${url.search}`;
  return target === '/' ? '/login' : `/login?redirect=${encodeURIComponent(target)}`;
}
