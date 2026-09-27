import type { Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/environment';
import { adminAccount } from '$lib/server/admin-routes';
import { auth } from '$lib/server/auth';
import { ownerAccount } from '$lib/server/membership';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const handleBetterAuth: Handle = async ({ event, resolve }) => {
  const session = await auth.api.getSession({ headers: event.request.headers });
  if (session) event.locals.user = session.user;

  return svelteKitHandler({ event, resolve, auth, building });
};

/** The area and everything under it, never a lookalike such as `/administrivia`. */
const within = (pathname: string, area: string) =>
  pathname === area || pathname.startsWith(`${area}/`);

// Route-prefix guards: the coarse net, not the only one. Exported for
// `hooks.server.spec.ts`, since this is the only guard several /admin form
// actions have; see docs/decisions.md, "A 403 from the hook renders src/error.html".
// Do not narrow these to let a layout answer: endpoints and actions run no layout.
// Keyed on the matched route, not `url.pathname`: routing decodes the path, so
// `/%61dmin/...` reaches the /admin routes while its raw pathname does not.
export const handleGuards: Handle = async ({ event, resolve }) => {
  const pathname = event.route.id ?? '';
  if (within(pathname, '/admin')) adminAccount(event);
  // The role and nothing else. Which restaurant an owner may see is
  // `requireMembership`'s question, and every route and action under /dashboard
  // must ask it itself; a POST runs no parent load.
  if (within(pathname, '/dashboard')) ownerAccount(event);

  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
