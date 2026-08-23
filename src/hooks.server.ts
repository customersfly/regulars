import type { Handle } from '@sveltejs/kit';
import { error, redirect } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/environment';
import { auth, isAdmin } from '$lib/server/auth';
import { loginUrlFor } from '$lib/server/redirect';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const handleBetterAuth: Handle = async ({ event, resolve }) => {
  const session = await auth.api.getSession({ headers: event.request.headers });

  if (session) {
    event.locals.session = session.session;
    event.locals.user = session.user;
  }

  return svelteKitHandler({ event, resolve, auth, building });
};

// Route-prefix guards. Individual +layout.server.ts / +page.server.ts files
// repeat the check they care about — this is the coarse net, not the only one,
// because a load function that forgets it shouldn't be one typo from public.
//
// Exported for `hooks.server.spec.ts`, which is the only guard several /admin
// form actions have (decisions.md §36) — narrowing this must fail the suite,
// not just the next person who tries it in production.
export const handleGuards: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  const { user } = event.locals;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!user) redirect(302, loginUrlFor(event.url));
    // Signed in as the wrong role: 403 rather than a redirect to login, which
    // would loop for an owner who is already signed in perfectly well. On a
    // full-page request an error from here is rendered by `src/error.html`, not
    // `+error.svelte` (a data request gets it as JSON and the client renders
    // `+error.svelte`) — the `admin/+layout.server.ts` repeat never runs
    // because this answers first.
    // Do not narrow this to let the layout render it: this is the only guard
    // the admin endpoints and actions have (decisions.md §36).
    if (!isAdmin(user)) error(403, 'This area is for CustomersFly administrators.');
  }

  if (pathname === '/account' && !user) redirect(302, loginUrlFor(event.url));

  // Prefix-matched like /admin, so a route added under /dashboard later
  // inherits the role check instead of depending on its author to repeat it.
  //
  // **This checks the role and nothing else.** *Which* restaurant an owner may
  // look at is named in the path, where anyone can type anything, and is
  // verified per request by `requireMembership` — not here, because a prefix
  // guard cannot know which of a route's parameters is a restaurant. So a new
  // route or action under /dashboard inherits no restaurant scoping from this
  // block and must call `requireMembership` itself. A form action especially:
  // a POST runs no parent layout load, so nothing above it will have checked.
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) {
    if (!user) redirect(302, loginUrlFor(event.url));
    // Admins are owners of every restaurant here (decisions.md §38); which one
    // is still `requireMembership`'s question, answered by the slug alone.
    if (!isAdmin(user) && user.role !== 'owner') {
      error(403, 'This area is for restaurant owners.');
    }
  }

  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
