import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../tests/support/requests';
import { resetDb } from '../../../../../../tests/support/db';
import {
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome,
  makeUser
} from '../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * The one decision this route makes is whose timezone the CSV is rendered in.
 * The unit specs all pass a literal zone, so without this spec the route could
 * hardcode 'UTC' — exactly how the off-by-a-day shipped — and the whole suite
 * would stay green.
 */

const eventFor = async (id: string) =>
  (await routeEvent('/admin/restaurants/[id]/offers/export', {
    user: await makeUser({ role: 'admin' }),
    params: { id }
  })) as unknown as Parameters<typeof GET>[0];

describe('GET /admin/restaurants/[id]/offers/export', () => {
  beforeEach(resetDb);

  it("renders dates in the restaurant's own timezone, from its row", async () => {
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    const { campaign } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: campaign.id },
      {
        issuedAt: new Date('2026-08-08T16:00:00Z'), // noon Aug 8 in New York
        clickedAt: new Date('2026-08-16T03:30:00Z') // 23:30 on Aug 15 in New York
      }
    );

    const body = await (await GET(await eventFor(rest.id))).text();
    // A late-evening click is stored past midnight UTC, which must not leak.
    expect(body).toContain('2026-08-15 23:30:00');
    expect(body).not.toContain('2026-08-16');
  });

  it('refuses the demo restaurant like every export', async () => {
    const rest = await makeRestaurant({ isDemo: true });
    await expect(GET(await eventFor(rest.id))).rejects.toMatchObject({ status: 403 });
  });
});
