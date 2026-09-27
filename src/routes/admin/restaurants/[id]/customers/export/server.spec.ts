import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../tests/support/requests';
import { resetDb } from '../../../../../../tests/support/db';
import { makeCustomer, makeRestaurant, makeUser } from '../../../../../../tests/support/seed';
import { GET } from './+server';

const eventFor = async (id: string) =>
  (await routeEvent('/admin/restaurants/[id]/customers/export', {
    user: await makeUser({ role: 'admin' }),
    params: { id }
  })) as unknown as Parameters<typeof GET>[0];

describe('GET /admin/restaurants/[id]/customers/export', () => {
  beforeEach(resetDb);

  it('downloads this restaurant’s guests, named after its slug, without their tokens', async () => {
    const rest = await makeRestaurant();
    const guest = await makeCustomer(rest.id, { name: 'Ada Lovelace' });
    await makeCustomer(await makeRestaurant().then((r) => r.id), { name: 'Somebody Else' });

    const res = await GET(await eventFor(rest.id));
    const body = await res.text();

    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="customersfly-${rest.slug}-customers.csv"`
    );
    expect(body).toContain('Ada Lovelace');
    expect(body).not.toContain('Somebody Else');
    expect(body).not.toContain(guest.unsubscribeToken);
  });

  it('refuses the demo restaurant', async () => {
    const rest = await makeRestaurant({ isDemo: true });
    await expect(GET(await eventFor(rest.id))).rejects.toMatchObject({ status: 403 });
  });
});
