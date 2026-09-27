import { restaurantOf } from '$lib/server/access';
import { listCustomers, parseQuery } from '$lib/server/customers';
import { parsePage } from '$lib/server/paging';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event.locals);
  const query = parseQuery(event.url);
  return {
    query,
    customers: await listCustomers(rest.id, parsePage(event.url), query)
  };
};
