import { restaurantFromParams } from '$lib/server/admin-routes';
import { listCustomers, parseQuery } from '$lib/server/customers';
import { parsePage } from '$lib/server/paging';
import type { PageServerLoad } from './$types';

// Wiring only. Authorization is the /admin guard in +layout.server.ts, which
// every route under the prefix inherits.
export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const query = parseQuery(event.url);
  return {
    restaurant: rest,
    query,
    customers: await listCustomers(rest.id, parsePage(event.url), query)
  };
};
