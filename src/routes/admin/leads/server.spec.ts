import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '$lib/server/db';
import { demoLead } from '$lib/server/db/schema';
import { resetDb } from '../../../tests/support/db';
import { routeEvent } from '../../../tests/support/requests';
import { makeUser } from '../../../tests/support/seed';
import { load } from './+page.server';
import { GET } from './export/+server';

async function seedLeads() {
  await db.insert(demoLead).values([
    {
      name: 'Older Lead',
      email: 'older@example.test',
      phone: '+16175550101',
      createdAt: new Date('2026-08-01T12:00:00Z'),
      notifiedAt: new Date('2026-08-01T12:00:05Z')
    },
    {
      name: 'Newer Lead',
      email: 'newer@example.test',
      createdAt: new Date('2026-08-03T12:00:00Z')
    }
  ]);
}

const eventFor = async (routeId: string) =>
  routeEvent(routeId, { user: await makeUser({ role: 'admin' }) });

describe('demo leads', () => {
  beforeEach(resetDb);

  it('lists leads newest first with how long ago each arrived', async () => {
    await seedLeads();

    const data = (await load(
      (await eventFor('/admin/leads')) as unknown as Parameters<typeof load>[0]
    )) as { leads: { name: string; notifiedAt: Date | null; agoLabel: string }[] };

    expect(data.leads.map((l) => l.name)).toEqual(['Newer Lead', 'Older Lead']);
    expect(data.leads[0].notifiedAt).toBeNull();
    expect(data.leads[1].agoLabel).toMatch(/ago/);
  });

  it('exports every lead as CSV with UTC times, blank where there is nothing', async () => {
    await seedLeads();

    const res = await GET(
      (await eventFor('/admin/leads/export')) as unknown as Parameters<typeof GET>[0]
    );
    const [header, , older] = (await res.text()).split('\r\n');

    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="customersfly-demo-leads.csv"'
    );
    expect(header).toBe('"Name","Email","Phone","Captured","Notified"');
    expect(older).toBe(
      '"Older Lead","older@example.test","\'+16175550101","2026-08-01T12:00:00.000Z","2026-08-01T12:00:05.000Z"'
    );
  });

  it('is for admins only', async () => {
    const owner = await makeUser();
    await expect(routeEvent('/admin/leads/export', { user: owner })).rejects.toMatchObject({
      status: 403
    });
  });
});
