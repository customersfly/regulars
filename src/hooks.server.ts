import type { Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/environment';
import { authorize } from '$lib/server/access';
import { auth } from '$lib/server/auth';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const handleBetterAuth: Handle = async ({ event, resolve }) => {
  const session = await auth.api.getSession({ headers: event.request.headers });
  if (session) event.locals.user = session.user;

  return svelteKitHandler({ event, resolve, auth, building });
};

/**
 * Every /admin and /dashboard request, page, action or endpoint, passes here.
 * A 403 thrown in a hook renders `src/error.html`, not `+error.svelte`.
 */
export const handleGuards: Handle = async ({ event, resolve }) => {
  await authorize(event);
  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
