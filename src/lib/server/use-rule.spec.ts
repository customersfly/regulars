import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { REDEMPTION_MODES, type Redemption } from '#lib/redemption.js';
import { makeCampaign, makeCustomer, makeOffer, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { offer, restaurant } from './db/schema.ts';
import { countUsed, qualifiedAt } from './use-rule.ts';

// "Used" follows the restaurant's doors: a click online, a redemption in store, either for
// both (a call writes the click), dated by the first.

const CLICK = new Date('2026-05-01T12:00:00Z');
const REDEEM = new Date('2026-05-02T12:00:00Z');
const STAMPS = [
  { clickedAt: null, redeemedAt: null },
  { clickedAt: CLICK, redeemedAt: null },
  { clickedAt: null, redeemedAt: REDEEM },
  { clickedAt: CLICK, redeemedAt: REDEEM },
];
/** When each use of `STAMPS` counts from, oldest first. */
const USES: Record<Redemption, Date[]> = {
  online: [CLICK, CLICK],
  'in-store': [REDEEM, REDEEM],
  both: [CLICK, CLICK, REDEEM],
};

test.for(REDEMPTION_MODES)(
  'counts and dates a %s restaurant’s uses through its own doors',
  async (mode, { db: _db }) => {
    const r = await makeRestaurant({ redemption: mode });
    const welcome = await makeCampaign(r);
    for (const stamps of STAMPS) await makeOffer(await makeCustomer(r), welcome, stamps);

    const [{ used }] = await db()
      .select({ used: countUsed(mode) })
      .from(offer)
      .where(eq(offer.restaurantId, r.id));
    expect(used).toBe(USES[mode].length);

    const dated = await db()
      .select({ at: qualifiedAt() })
      .from(offer)
      .innerJoin(restaurant, eq(offer.restaurantId, restaurant.id))
      .where(eq(offer.restaurantId, r.id));
    // A raw `sql` value may come back as a string.
    const uses = dated.flatMap(({ at }) => (at === null ? [] : [new Date(at)]));
    expect(uses.sort((a, b) => a.getTime() - b.getTime())).toEqual(USES[mode]);
  },
);
