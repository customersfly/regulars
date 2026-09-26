import { restaurantCsv } from '$lib/server/admin-routes';
import { offerCsvRows } from '$lib/server/offer-list';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) =>
  restaurantCsv(event, 'offers', (rest) => offerCsvRows(rest.id, rest.timezone));
