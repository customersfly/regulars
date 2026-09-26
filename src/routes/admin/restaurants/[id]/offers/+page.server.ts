import { restaurantFromParams } from '$lib/server/admin-routes';
import { parseQuery } from '$lib/server/customers';
import { parsePage } from '$lib/server/paging';
import { listOffers, offerTotals, parseFilter } from '$lib/server/offer-list';
import type { PageServerLoad } from './$types';

// Wiring only. Authorization is the /admin guard in +layout.server.ts, which
// every route under the prefix inherits.
//
// No actions: an offer is a tracked link, and there is nothing on it to
// correct by hand — no redemption to undo, no check to record, no expiry to
// extend. The list states, and the export copies.

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const filter = parseFilter(event.url.searchParams.get('filter'));
  const query = parseQuery(event.url);
  const [offers, totals] = await Promise.all([
    listOffers(rest.id, parsePage(event.url), filter, query),
    offerTotals(rest.id)
  ]);
  return { filter, query, offers, totals };
};
