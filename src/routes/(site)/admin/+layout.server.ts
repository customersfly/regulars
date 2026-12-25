import { count } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { demoLead } from '#lib/server/db/schema.js';
import { requireAdmin } from '#lib/server/guards.js';
import type { LayoutServerLoad } from './$types';

// The guard for every console page; the leads tab carries their count.
export const load: LayoutServerLoad = async () => {
  requireAdmin();
  const [{ leads }] = await db().select({ leads: count() }).from(demoLead);
  return { leadCount: leads };
};
