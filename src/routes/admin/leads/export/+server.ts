import { desc } from 'drizzle-orm';
import { csvDate, csvResponse } from '$lib/server/csv';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  const leads = await db
    .select({
      name: demoLead.name,
      email: demoLead.email,
      createdAt: demoLead.createdAt,
      notifiedAt: demoLead.notifiedAt
    })
    .from(demoLead)
    .orderBy(desc(demoLead.createdAt));

  const rows = [
    ['Name', 'Email', 'Captured', 'Notified'],
    ...leads.map((lead) => [
      lead.name,
      lead.email,
      csvDate(lead.createdAt),
      csvDate(lead.notifiedAt)
    ])
  ];

  return csvResponse('customersfly-demo-leads.csv', rows);
};
