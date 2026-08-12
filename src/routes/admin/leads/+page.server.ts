import { desc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({
  leads: await db
    .select({
      id: demoLead.id,
      name: demoLead.name,
      email: demoLead.email,
      phone: demoLead.phone,
      createdAt: demoLead.createdAt,
      notifiedAt: demoLead.notifiedAt
    })
    .from(demoLead)
    .orderBy(desc(demoLead.createdAt))
});
