import { count, desc, sql } from 'drizzle-orm';
import { paged, parsePage } from '#lib/server/admin-lists.js';
import { db } from '#lib/server/db/index.js';
import { demoLead } from '#lib/server/db/schema.js';
import { formatAge } from '#lib/server/time.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
  const req = parsePage(url);
  const page = db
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
    // The id settles a tie, so a row cannot sit on two pages.
    .orderBy(desc(demoLead.createdAt), desc(demoLead.id))
    .limit(req.perPage)
    .offset(req.offset);
  // The tiles count every lead, not the page: leads are never purged, so the
  // list is the one table here that only grows.
  const totals = db
    .select({
      total: count(),
      thisWeek: sql<number>`count(*) filter (where ${demoLead.createdAt} > now() - interval '7 days')::int`,
      // `notifiedAt` is our alert mail, not anything the lead received: a null
      // means the row arrived and nobody was told.
      unalerted: sql<number>`count(*) filter (where ${demoLead.notifiedAt} is null)::int`
    })
    .from(demoLead);
  const [rows, [{ total, thisWeek, unalerted }]] = await Promise.all([page, totals]);

  return {
    // Formatted here because `formatAge` is server-only, and shipping the
    // instant would have the browser re-derive it against a different clock.
    leads: paged(
      rows.map((row) => ({ ...row, agoLabel: formatAge(row.ageSeconds) })),
      total,
      req
    ),
    thisWeek,
    unalerted
  };
};
