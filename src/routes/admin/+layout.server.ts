import { error, redirect } from '@sveltejs/kit';
import { count } from 'drizzle-orm';
import { isAdmin } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import { loginUrlFor } from '$lib/server/redirect';
import type { LayoutServerLoad } from './$types';

// hooks.server.ts already guards this prefix. Repeating it here is deliberate:
// the hook is one edit away from being narrowed, and everything under /admin
// reads every restaurant's data.
export const load: LayoutServerLoad = async (event) => {
  if (!event.locals.user) redirect(302, loginUrlFor(event.url));
  if (!isAdmin(event.locals.user)) error(403, 'This area is for CustomersFly administrators.');

  // The lead count rides in the nav on every admin page, which is the point:
  // leads are the only thing under /admin that arrives on its own, and a tab
  // reading "Demo leads" tells nobody whether it is worth opening. One count
  // over a table that holds a row per prospect and is never purged.
  const [leads] = await db.select({ total: count() }).from(demoLead);

  return { admin: event.locals.user, leadCount: leads?.total ?? 0 };
};
