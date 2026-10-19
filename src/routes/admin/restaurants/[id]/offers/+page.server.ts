import { restaurantOf } from '#lib/server/access.js';
import {
  listOffers,
  offerTotals,
  parseFilter,
  parsePage,
  parseQuery
} from '#lib/server/admin-lists.js';
import type { PageServerLoad } from './$types';

// No actions: an offer is a tracked link with nothing on it to correct by hand.
export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);
  const filter = parseFilter(event.url.searchParams.get('filter'));
  const query = parseQuery(event.url);
  const [offers, totals] = await Promise.all([
    listOffers(rest.id, parsePage(event.url), filter, query),
    offerTotals(rest.id)
  ]);
  return { filter, query, offers, totals };
};
