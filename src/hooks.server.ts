import type { RequestEvent } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { DATABASE_URL } from '$app/env/private';
import { createInitialModeExpression } from 'mode-watcher';
import { authHandler, sessionUser } from '#lib/server/auth.js';
import { closeAfter, useDatabase } from '#lib/server/db/index.js';

export const init: ServerInit = async () => {
  // Not `$app/env`'s `dev`: Vite replaces this before chunking, so a build emits no PGlite
  // chunk at all (the adapter uploads every emitted file, reachable or not).
  if (import.meta.env.DEV && !DATABASE_URL) {
    const { openDevDatabase } = await import('#lib/server/db/dev.js');
    useDatabase(await openDevDatabase());
  }
};

// mode-watcher's own pre-paint theme script, written into app.html's nonced tag: injected by
// the component it would carry no nonce and the content security policy would block it. The
// options match `<ModeWatcher defaultMode="light">` in the `(site)` layout.
const THEME_SCRIPT = createInitialModeExpression({ defaultMode: 'light' });

/**
 * Resolves the session into `locals.user` and nothing more: each load, endpoint and remote
 * function checks access itself through `guards.ts`. Every response leaves with the security
 * headers; the content security policy is Kit's `csp` option in vite.config.ts.
 */
export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith('/api/auth/')) {
    event.locals.user = null;
    return secured(event, closeAfter(event.locals, await authHandler(event.request)));
  }
  event.locals.user = await sessionUser(event.request.headers);
  // A guest page wears no site theme, so it gets an empty script.
  const theme = isGuestRoute(event) ? '' : THEME_SCRIPT;
  const response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%regulars.theme%', theme),
  });
  return secured(event, closeAfter(event.locals, response));
};

const isGuestRoute = (event: RequestEvent) => event.route.id?.startsWith('/(guest)') ?? false;

function secured(event: RequestEvent, response: Response): Response {
  const headers: Record<string, string> = {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    // Guest URLs carry bearer tokens (`/go/{token}`, `?token=`): nothing they link to sees them.
    'referrer-policy': isGuestRoute(event) ? 'no-referrer' : 'strict-origin-when-cross-origin',
  };
  if (!dev) headers['strict-transport-security'] = 'max-age=31536000';
  try {
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  } catch {
    // A redirect or fetched response has immutable headers: copy it once.
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers)) copy.headers.set(name, value);
    return copy;
  }
}
