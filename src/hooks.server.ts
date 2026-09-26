import type { Handle } from '@sveltejs/kit';
import { error, redirect } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/environment';
import { auth, isAdmin } from '$lib/server/auth';
import { loginUrlFor } from '$lib/server/redirect';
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
export const handleGuards: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  const admin = within(pathname, '/admin');
  const dashboard = within(pathname, '/dashboard');
  if (!admin && !dashboard) return resolve(event);

  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url));

  // Wrong role: 403 rather than a login redirect, which would loop for a signed-in owner.
  // Do not narrow this to let the layout render it: endpoints and actions run no layout.
  if (admin && !isAdmin(user)) error(403, 'This area is for CustomersFly administrators.');

  // This checks the role and nothing else. Which restaurant an owner may see is
  // `requireMembership`'s question, and every route and action under /dashboard
  // must ask it itself; a POST runs no parent load.
  if (dashboard && !isAdmin(user) && user.role !== 'owner') {
    error(403, 'This area is for restaurant owners.');
  }

  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
