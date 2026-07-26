import { error, redirect } from '@sveltejs/kit';
import { isAdmin } from '$lib/server/auth';
import { loginUrlFor } from '$lib/server/redirect';
import type { LayoutServerLoad } from './$types';

// hooks.server.ts already guards this prefix. Repeating it here is deliberate:
// the hook is one edit away from being narrowed, and everything under /admin
// reads every restaurant's data.
export const load: LayoutServerLoad = (event) => {
  if (!event.locals.user) redirect(302, loginUrlFor(event.url));
  if (!isAdmin(event.locals.user)) error(403, 'This area is for CustomersFly administrators.');
  return { admin: event.locals.user };
};
