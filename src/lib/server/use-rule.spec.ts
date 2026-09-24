import { and, eq, isNotNull } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { offer, restaurant } from './db/schema';
import { countUsed, qualifiedAt } from './use-rule';
import { REDEMPTION_MODES, type Redemption } from '$lib/redemption';

/**
 * The rule, as a table: which of an offer's stamps make it used, per mode. Both
 * SQL forms are held to it, the per-mode aggregate the dashboards count with
 * and the per-row expression the referral reward is paid on.
 */
const STAMPS = {
  untouched: {},
  clicked: { clickedAt: new Date('2026-07-01T12:00:00Z') },
  redeemed: { redeemedAt: new Date('2026-07-02T12:00:00Z') },
  both: {
    clickedAt: new Date('2026-07-01T12:00:00Z'),
    redeemedAt: new Date('2026-07-02T12:00:00Z')
  }
} as const;

const USED: Record<Redemption, (keyof typeof STAMPS)[]> = {
  online: ['clicked', 'both'],
  'in-store': ['redeemed', 'both'],
  both: ['clicked', 'redeemed', 'both']
};

async function restaurantWithEveryStamp(mode: Redemption) {
  const rest = await makeRestaurant({ redemption: mode });
  const { campaign: welcome } = await makeWelcome(rest.id);
  const ids = new Map<string, keyof typeof STAMPS>();
  for (const [name, stamps] of Object.entries(STAMPS)) {
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      stamps
    );
    ids.set(off.id, name as keyof typeof STAMPS);
  }
  return { rest, ids };
}

describe('the use rule', () => {
  beforeEach(resetDb);

  for (const mode of REDEMPTION_MODES) {
    it(`counts a ${mode} restaurant's uses through its own doors`, async () => {
      const { rest } = await restaurantWithEveryStamp(mode);
      const db = await testDb();

      const [row] = await db
        .select({ used: countUsed(mode) })
        .from(offer)
        .where(eq(offer.restaurantId, rest.id));

      expect(row.used).toBe(USED[mode].length);
    });

    it(`dates a ${mode} restaurant's use by the same rule, per row`, async () => {
      const { rest, ids } = await restaurantWithEveryStamp(mode);
      const db = await testDb();

      const rows = await db
        .select({ id: offer.id, at: qualifiedAt() })
        .from(offer)
        .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
        .where(and(eq(offer.restaurantId, rest.id), isNotNull(qualifiedAt())));

      expect(rows.map((r) => ids.get(r.id)).sort()).toEqual([...USED[mode]].sort());
      // Through both doors, the earlier one counts.
      const both = rows.find((r) => ids.get(r.id) === 'both');
      expect(new Date(both!.at!).toISOString()).toBe(
        mode === 'in-store'
          ? STAMPS.both.redeemedAt.toISOString()
          : STAMPS.both.clickedAt.toISOString()
      );
    });
  }
});
