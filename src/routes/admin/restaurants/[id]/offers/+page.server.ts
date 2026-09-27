import { restaurantOf } from '$lib/server/access';
import {
  listOffers,
  offerTotals,
  parseFilter,
  parsePage,
  parseQuery
} from '$lib/server/admin-lists';
import type { PageServerLoad } from './$types';

// No actions: an offer is a tracked link with nothing on it to correct by hand.
export const load: PageServerLoad = async (event) => {
  void event.params.id; // see the layout's load
  const rest = restaurantOf(event.locals);
  const filter = parseFilter(event.url.searchParams.get('filter'));
  const query = parseQuery(event.url);
  const [offers, totals] = await Promise.all([
    listOffers(rest.id, parsePage(event.url), filter, query),
    offerTotals(rest.id)
  ]);
  return { filter, query, offers, totals };
};
