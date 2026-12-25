import { leadCsv } from '#lib/server/admin-lists.js';
import { csvResponse } from '#lib/server/csv.js';
import { requireAdmin } from '#lib/server/guards.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  requireAdmin();
  return csvResponse('demo-leads.csv', await leadCsv());
};
