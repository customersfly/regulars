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
 * A remote call is left to the function: it authorizes itself (`ownerRestaurant`,
 * `adminRestaurant`, `requireAdmin` in `access.ts`), so its login redirect reaches
 * the client as a redirect it follows. The route a remote call matches comes from
 * a header the client sets, which is no basis for authorization either way.
 */
export const handleGuards: Handle = async ({ event, resolve }) => {
  if (!event.isRemoteRequest) await authorize(event);
  return resolve(event);
};

export const handle: Handle = sequence(handleBetterAuth, handleGuards);
