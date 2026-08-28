import { assertExportable, exportFilename, restaurantFromParams } from '$lib/server/admin-routes';
import { csvResponse } from '$lib/server/csv';
import { offerCsvRows } from '$lib/server/offer-list';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
  const rest = await restaurantFromParams(event);
  assertExportable(rest);
  return csvResponse(exportFilename(rest, 'offers'), await offerCsvRows(rest.id, rest.timezone));
};
