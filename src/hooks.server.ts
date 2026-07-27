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
const handleGuards: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  const { user } = event.locals;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!user) redirect(302, loginUrlFor(event.url));
    // Signed in as the wrong role: 403 rather than a redirect to login, which
    // would loop for an owner who is already signed in perfectly well.
    if (!isAdmin(user)) error(403, 'This area is for CustomersFly administrators.');
  }

  if (pathname === '/account' && !user) redirect(302, loginUrlFor(event.url));

  // Only the signed-in check here; which restaurant an owner may look at is
  // decided in the page load, from their session.
  if (pathname === '/dashboard' && !user) redirect(302, loginUrlFor(event.url));

  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
