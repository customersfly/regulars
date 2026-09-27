import { restaurantOf } from '$lib/server/access';
import { listCustomers, parsePage, parseQuery } from '$lib/server/admin-lists';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event.locals);
  const query = parseQuery(event.url);
  return {
    query,
    customers: await listCustomers(rest.id, parsePage(event.url), query)
  };
};
