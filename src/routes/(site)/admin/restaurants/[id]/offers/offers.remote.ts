import { query } from '$app/server';
import * as v from 'valibot';
import { listOffers, OFFER_FILTERS, offerTotals } from '#lib/server/admin-lists.js';
import { requireRestaurantById } from '#lib/server/guards.js';

/** One page of a restaurant's offers under a filter and a guest search, with the totals. */
export const getOffers = query(
  v.object({
    id: v.string(),
    q: v.optional(v.string(), ''),
    page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
    filter: v.optional(v.picklist(OFFER_FILTERS), 'all'),
  }),
  async ({ id, q, page, filter }) => {
    const r = await requireRestaurantById(id);
    const [offers, totals] = await Promise.all([
      listOffers(r.id, { query: q, page, filter }),
      offerTotals(r.id),
    ]);
    return { timezone: r.timezone, redemption: r.redemption, isDemo: r.isDemo, offers, totals };
  },
);
