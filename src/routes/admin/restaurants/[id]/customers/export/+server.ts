import { restaurantOf } from '$lib/server/access';
import { csvResponse, refuseDemoExport } from '$lib/server/csv';
import { customerCsvRows } from '$lib/server/admin-lists';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
  const rest = refuseDemoExport(restaurantOf({ locals, params }));
  return csvResponse(`customersfly-${rest.slug}-customers.csv`, await customerCsvRows(rest.id));
};
