import { query } from '$app/server';
import * as v from 'valibot';
import { listLeads } from '#lib/server/admin-lists.js';
import { requireAdmin } from '#lib/server/guards.js';

/** One page of demo leads with the totals over all of them. */
export const getLeads = query(v.pipe(v.number(), v.integer(), v.minValue(1)), async (page) => {
  requireAdmin();
  return listLeads(page);
});
