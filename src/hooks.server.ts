import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { authorize } from '#lib/server/access.js';
import { auth } from '#lib/server/auth.js';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const handleBetterAuth: Handle = async ({ event, resolve }) => {
  const session = await auth.api.getSession({ headers: event.request.headers });
  if (session) event.locals.user = session.user;

  return svelteKitHandler({ event, resolve, auth, building });
};

/**
 * Every /admin and /dashboard request, page, action or endpoint, passes here.
 * A 403 thrown in a hook renders `src/error.html`, not `+error.svelte`.
 *
 * A remote call is left to the function: the route it names comes from a
 * header the client sets, so it is built with a guard of its own (`ownerForm`,
 * `adminForm` and `adminCommand` in `access.ts`).
 */
export const handleGuards: Handle = async ({ event, resolve }) => {
  if (!event.isRemoteRequest) await authorize(event);
  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
