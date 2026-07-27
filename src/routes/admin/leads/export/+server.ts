import { desc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

/**
 * Quotes a value for CSV. Every field is quoted rather than only the ones that
 * need it — and a leading =, +, - or @ is prefixed with a quote, so a
 * spreadsheet treats a crafted name as text instead of a formula.
 */
function csvCell(value: string): string {
  const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${guarded.replaceAll('"', '""')}"`;
}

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
      lead.createdAt.toISOString(),
      lead.notifiedAt?.toISOString() ?? ''
    ])
  ];

  return new Response(rows.map((row) => row.map(csvCell).join(',')).join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="customersfly-demo-leads.csv"'
    }
  });
};
