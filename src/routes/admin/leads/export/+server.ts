import { desc } from 'drizzle-orm';
import { csvDate, csvResponse } from '#lib/server/csv.js';
import { db } from '#lib/server/db/index.js';
import { demoLead } from '#lib/server/db/schema.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  const leads = await db
    .select({
      name: demoLead.name,
      email: demoLead.email,
      phone: demoLead.phone,
      createdAt: demoLead.createdAt,
      notifiedAt: demoLead.notifiedAt
    })
    .from(demoLead)
    .orderBy(desc(demoLead.createdAt));

  const rows = [
    ['Name', 'Email', 'Phone', 'Captured', 'Notified'],
    ...leads.map((lead) => [
      lead.name,
      lead.email,
      lead.phone ?? '',
      csvDate(lead.createdAt),
      csvDate(lead.notifiedAt)
    ])
  ];

  return csvResponse('customersfly-demo-leads.csv', rows);
};
