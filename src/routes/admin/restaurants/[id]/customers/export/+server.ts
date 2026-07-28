import { assertExportable, exportFilename, restaurantFromParams } from '$lib/server/admin-routes';
import { csvResponse } from '$lib/server/csv';
import { customerCsvRows } from '$lib/server/customers';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
  const rest = await restaurantFromParams(event);
  assertExportable(rest);
  return csvResponse(exportFilename(rest, 'customers'), await customerCsvRows(rest.id));
};
