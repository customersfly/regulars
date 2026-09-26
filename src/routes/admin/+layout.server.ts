import { count } from 'drizzle-orm';
import { adminAccount } from '$lib/server/admin-routes';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import type { LayoutServerLoad } from './$types';

// hooks.server.ts already guards this prefix. Repeating it here is deliberate:
// the hook is one edit away from being narrowed, and everything under /admin
// reads every restaurant's data.
export const load: LayoutServerLoad = async (event) => {
  const admin = adminAccount(event);

  // The lead count rides in the nav on every admin page, which is the point:
  // leads are the only thing under /admin that arrives on its own, and a tab
  // reading "Demo leads" tells nobody whether it is worth opening. One count
  // over a table that holds a row per prospect and is never purged.
  const [leads] = await db.select({ total: count() }).from(demoLead);

  return { admin, leadCount: leads.total };
};
