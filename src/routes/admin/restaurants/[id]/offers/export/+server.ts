import { restaurantOf } from '$lib/server/access';
import { csvResponse, refuseDemoExport } from '$lib/server/csv';
import { offerCsvRows } from '$lib/server/admin-lists';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
  const rest = refuseDemoExport(restaurantOf(locals));
  return csvResponse(
    `customersfly-${rest.slug}-offers.csv`,
    await offerCsvRows(rest.id, rest.timezone)
  );
};
