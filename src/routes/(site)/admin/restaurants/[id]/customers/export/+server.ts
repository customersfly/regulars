import { error } from '@sveltejs/kit';
import { customerCsv } from '#lib/server/admin-lists.js';
import { csvResponse } from '#lib/server/csv.js';
import { requireRestaurantById } from '#lib/server/guards.js';
import type { RequestHandler } from './$types';

// The demo's guests are visitors who tried it: their details are not the operator's to export.
export const GET: RequestHandler = async ({ params }) => {
  const r = await requireRestaurantById(params.id);
  if (r.isDemo) error(403, 'The details of people who tried the demo are not exported.');
  return csvResponse(`${r.slug}-customers.csv`, await customerCsv(r.id));
};
