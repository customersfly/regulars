import { count } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
  // Leads are the one thing under /admin that arrives on its own, so the tab carries a count.
  const [leads] = await db.select({ total: count() }).from(demoLead);
  return { admin: locals.user!, leadCount: leads.total };
};
