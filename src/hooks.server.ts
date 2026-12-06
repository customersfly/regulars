import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { DATABASE_URL } from '$app/env/private';
import { auth, sessionUser } from '#lib/server/auth.js';
import { closeAfter, useDatabase } from '#lib/server/db/index.js';

export const init: ServerInit = async () => {
	// Not `$app/env`'s `dev`: Vite replaces this before chunking, so a build emits no PGlite
	// chunk at all (the adapter uploads every emitted file, reachable or not).
	if (import.meta.env.DEV && !DATABASE_URL) {
		const { openDevDatabase } = await import('#lib/server/db/dev.js');
		useDatabase(await openDevDatabase());
	}
};

/**
 * Resolves the session into `locals.user` and nothing more: each load, endpoint and remote
 * function checks access itself through `guards.ts`.
 */
export const handle: Handle = async ({ event, resolve }) => {
	if (event.url.pathname.startsWith('/api/auth/')) {
		event.locals.user = null;
		return closeAfter(event.locals, await auth().handler(event.request));
	}
	event.locals.user = await sessionUser(event.request.headers);
	return closeAfter(event.locals, await resolve(event));
};
