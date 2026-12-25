import { invalid } from '@sveltejs/kit';
import { form, query } from '$app/server';
import * as v from 'valibot';
import { listCustomers } from '#lib/server/admin-lists.js';
import { requireRestaurantById } from '#lib/server/guards.js';
import { forgetGuest } from '#lib/server/guests.js';

const id = v.pipe(v.string(), v.minLength(1));

/** One page of a restaurant's guests, searched by name, email or phone. */
export const getCustomers = query(
  v.object({
    id: v.string(),
    q: v.optional(v.string(), ''),
    page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
  }),
  async ({ id, q, page }) => {
    const r = await requireRestaurantById(id);
    return {
      timezone: r.timezone,
      isDemo: r.isDemo,
      customers: await listCustomers(r.id, q, page),
    };
  },
);

/**
 * Removes one guest of the guarded restaurant for good, with their gifts and message history.
 * A guest of another restaurant is matched within this one, so it is "not on this list".
 */
export const forgetCustomer = form(v.object({ id, customerId: id }), async (args) => {
  const r = await requireRestaurantById(args.id);
  if (!(await forgetGuest(r.id, args.customerId))) {
    invalid('That guest is no longer on this list. Someone may have removed them already.');
  }
  return { forgotten: true };
});
