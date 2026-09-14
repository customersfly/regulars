import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { makeCustomer, makePartner, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import type { DayPoint } from '$lib/dashboard/series';
import { ownerStats } from './dashboard-stats';

/**
 * The owner dashboard's "Signups by source" (decisions.md §53), through the
 * same `ownerStats` assembly the page reads — so a mismatch between its
 * `Promise.all` and the destructuring would fail here rather than on the page.
 */

const total = (points: DayPoint[]) => points.reduce((sum, p) => sum + p.value, 0);

describe('ownerStats sources', () => {
  beforeEach(resetDb);

  it('draws no source table for a restaurant without partner codes', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeCustomer(rest.id);

    expect((await ownerStats(rest)).sources).toEqual([]);
  });

  it('carries a row per source once there is a partner, adding up to the signups', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    await makeCustomer(rest.id, { partnerId: barber.id });
    await makeCustomer(rest.id);
    await makeCustomer(rest.id);

    const stats = await ownerStats(rest);

    expect(stats.sources.map((s) => s.name)).toEqual(['Table card / direct', 'Main Street Barber']);
    expect(stats.sources.map((s) => total(s.signups))).toEqual([2, 1]);
    expect(stats.sources.reduce((sum, s) => sum + total(s.signups), 0)).toBe(stats.signups);
  });
});
