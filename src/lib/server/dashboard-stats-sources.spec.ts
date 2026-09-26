import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { makeCustomer, makePartner, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { DIRECT_SOURCE } from '$lib/constants';
import type { DayPoint } from '$lib/dashboard/series';
import { dashboardStats } from './dashboard-stats';

// "Signups by source" through the same `dashboardStats` assembly the page reads.

const total = (points: DayPoint[]) => points.reduce((sum, p) => sum + p.value, 0);

describe('dashboardStats sources', () => {
  beforeEach(resetDb);

  it('draws no source table for a restaurant without partner codes', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeCustomer(rest.id);

    expect((await dashboardStats(rest)).sources).toEqual([]);
  });

  it('carries a row per source once there is a partner, adding up to the signups', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    await makeCustomer(rest.id, { partnerId: barber.id });
    await makeCustomer(rest.id);
    await makeCustomer(rest.id);

    const stats = await dashboardStats(rest);

    expect(stats.sources.map((s) => s.name)).toEqual([DIRECT_SOURCE, 'Main Street Barber']);
    expect(stats.sources.map((s) => total(s.signups))).toEqual([2, 1]);
    expect(stats.sources.reduce((sum, s) => sum + total(s.signups), 0)).toBe(stats.signups);
  });
});
