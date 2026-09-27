import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { findRow, resetDb, testDb } from '../../../tests/support/db';
import { makeBroadcast, makeRestaurant, makeRun } from '../../../tests/support/seed';
import { campaign, campaignRun } from './schema';

// Migration 0039 settles broadcasts the old two-step writes left half-done. The test
// database is migrated empty, so its statements never meet a row there; this runs
// them against some.

const STATEMENTS = readFileSync('drizzle/0039_settle_crashed_broadcasts.sql', 'utf8')
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .filter(Boolean);

async function migrate() {
  const db = await testDb();
  for (const statement of STATEMENTS) await db.execute(sql.raw(statement));
}

describe('migration 0039', () => {
  beforeEach(resetDb);

  it('marks a sending campaign whose run finished as sent, at the run’s finish', async () => {
    const rest = await makeRestaurant();
    const crashed = await makeBroadcast(rest.id, { status: 'sending' });
    const finishedAt = new Date('2026-09-01T12:00:00Z');
    await makeRun(crashed.id, { status: 'done', finishedAt });

    await migrate();

    expect(await findRow(campaign, crashed.id)).toMatchObject({
      status: 'sent',
      sentAt: finishedAt
    });
  });

  it('leaves a campaign that is still sending alone', async () => {
    const rest = await makeRestaurant();
    const live = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(live.id, { status: 'done', finishedAt: new Date() });
    await makeRun(live.id, { status: 'running' });

    await migrate();

    expect((await findRow(campaign, live.id)).status).toBe('sending');
  });

  it('closes a run left running under a stopped campaign, and only there', async () => {
    const rest = await makeRestaurant();
    const stopped = await makeBroadcast(rest.id, { status: 'cancelled' });
    const stuck = await makeRun(stopped.id, { status: 'running' });
    const sending = await makeBroadcast(rest.id, { status: 'sending' });
    const live = await makeRun(sending.id, { status: 'running' });

    await migrate();

    expect((await findRow(campaignRun, stuck.id)).status).toBe('cancelled');
    expect((await findRow(campaignRun, live.id)).status).toBe('running');
  });
});
