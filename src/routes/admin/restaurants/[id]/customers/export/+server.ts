import { restaurantCsv } from '$lib/server/admin-routes';
import { customerCsvRows } from '$lib/server/customers';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) =>
  restaurantCsv(event, 'customers', (rest) => customerCsvRows(rest.id));
