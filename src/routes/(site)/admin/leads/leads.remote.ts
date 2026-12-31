import { invalid } from '@sveltejs/kit';
import { form, query } from '$app/server';
import * as v from 'valibot';
import { listLeads } from '#lib/server/admin-lists.js';
import { deleteLead } from '#lib/server/demo.js';
import { requireAdmin } from '#lib/server/guards.js';

/** One page of demo leads with the totals over all of them. */
export const getLeads = query(v.pipe(v.number(), v.integer(), v.minValue(1)), async (page) => {
  requireAdmin();
  return listLeads(page);
});

/** Deletes one lead for good, for someone who asks to have their details removed. */
export const removeLead = form(
  v.object({ id: v.pipe(v.string(), v.minLength(1)) }),
  async ({ id }) => {
    requireAdmin();
    if (!(await deleteLead(id))) {
      invalid('That lead is no longer on this list. Someone may have deleted it already.');
    }
  },
);
