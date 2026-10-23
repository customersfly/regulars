import { desc, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { demoLead } from '#lib/server/db/schema.js';
import { formatAge } from '#lib/server/time.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
  const rows = await db
    .select({
      id: demoLead.id,
      name: demoLead.name,
      email: demoLead.email,
      phone: demoLead.phone,
      createdAt: demoLead.createdAt,
      notifiedAt: demoLead.notifiedAt,
      // Age taken in SQL rather than by comparing the fetched timestamp
      // against the app's clock, for the same reason `jobHealth` does it: the
      // number this page shows and the number the database holds can then
      // never disagree. The exact date is rendered too — "3 days ago" is what
      // an admin triages by, the date is what they quote in a reply.
      ageSeconds: sql<number>`extract(epoch from (now() - ${demoLead.createdAt}))::int`
    })
    .from(demoLead)
    .orderBy(desc(demoLead.createdAt));

  return {
    // Formatted here because `formatAge` is server-only, and shipping the
    // instant would have the browser re-derive it against a different clock.
    leads: rows.map((row) => ({ ...row, agoLabel: formatAge(row.ageSeconds) }))
  };
};
