import { describe, expect } from 'vitest';
import { demoLead } from '#lib/server/db/schema.js';
import type { TestDb } from '../../../tests/support/db';
import { routeEvent, settle } from '../../../tests/support/requests';
import { test } from '../../../tests/support/test';
import { load } from './+page.server';
import { GET } from './export/+server';

const seedLeads = (db: TestDb) =>
  db.insert(demoLead).values([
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

describe('demo leads', () => {
  test('lists leads newest first with how long ago each arrived', async ({ db, admin }) => {
    await seedLeads(db);

    const data = (await load(
      (await routeEvent('/admin/leads', { user: admin })) as unknown as Parameters<typeof load>[0]
    )) as { leads: { name: string; notifiedAt: Date | null; agoLabel: string }[] };

    expect(data.leads.map((l) => l.name)).toEqual(['Newer Lead', 'Older Lead']);
    expect(data.leads[0].notifiedAt).toBeNull();
    expect(data.leads[1].agoLabel).toMatch(/ago/);
  });

  test('exports every lead as CSV with UTC times, blank where there is nothing', async ({
    db,
    admin
  }) => {
    await seedLeads(db);

    const res = await GET(
      (await routeEvent('/admin/leads/export', { user: admin })) as unknown as Parameters<
        typeof GET
      >[0]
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

  test('is for admins only', async ({ owner }) => {
    const outcome = await settle(() => routeEvent('/admin/leads/export', { user: owner }));
    expect(outcome).toMatchObject({ kind: 'error', status: 403 });
  });
});
