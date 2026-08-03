import { beforeEach, describe, expect, it } from 'vitest';
import { offerExpiresAt } from '$lib/server/time';
import { resetDb } from '../../../../../../tests/support/db';
import {
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * The one decision this route makes is whose timezone the CSV is rendered in.
 * The unit specs all pass a literal zone, so without this spec the route could
 * hardcode 'UTC' — exactly how the off-by-a-day shipped — and the whole suite
 * would stay green.
 */

const eventFor = (id: string) => ({ params: { id } }) as unknown as Parameters<typeof GET>[0];

describe('GET /admin/restaurants/[id]/offers/export', () => {
  beforeEach(resetDb);

  it("renders dates in the restaurant's own timezone, from its row", async () => {
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    const { campaign } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const issued = new Date('2026-08-08T16:00:00Z'); // noon Aug 8 in New York
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: campaign.id },
      { issuedAt: issued, expiresAt: offerExpiresAt(issued, 7, rest.timezone) }
    );

    const body = await (await GET(eventFor(rest.id))).text();
    // End of Aug 15, New York — stored as ~04:00Z Aug 16, which must not leak.
    expect(body).toContain('"2026-08-15"');
    expect(body).not.toContain('2026-08-16');
  });

  it('refuses the demo restaurant like every export', async () => {
    const rest = await makeRestaurant({ isDemo: true });
    await expect(GET(eventFor(rest.id))).rejects.toMatchObject({ status: 403 });
  });
});
