import { query } from '$app/server';
import * as v from 'valibot';
import { listCustomers } from '#lib/server/admin-lists.js';
import { requireRestaurantById } from '#lib/server/guards.js';

/** One page of a restaurant's guests, searched by name, email or phone. */
export const getCustomers = query(
	v.object({
		id: v.string(),
		q: v.optional(v.string(), ''),
		page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1)
	}),
	async ({ id, q, page }) => {
		const r = await requireRestaurantById(id);
		return {
			timezone: r.timezone,
			isDemo: r.isDemo,
			customers: await listCustomers(r.id, q, page)
		};
	}
);
