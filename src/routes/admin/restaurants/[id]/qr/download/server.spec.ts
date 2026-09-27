import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../tests/support/requests';
import { qrPng } from '$lib/server/qr-png';
import { qrSvg } from '$lib/server/qr';
import { resetDb } from '../../../../../../tests/support/db';
import { thrownBy } from '../../../../../../tests/support/thrown';
import { makeRestaurant, makeUser } from '../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * The admin QR download. Auth is the /admin hooks guard, so what this file
 * pins is the files themselves: which format each URL serves, that the
 * filename names the restaurant, and that the code encodes the signup page on
 * the origin the request came from.
 */

const eventFor = async (id: string, query = '') =>
  (await routeEvent('/admin/restaurants/[id]/qr/download', {
    user: await makeUser({ role: 'admin' }),
    params: { id },
    path: `/admin/restaurants/${id}/qr/download${query}`
  })) as unknown as Parameters<typeof GET>[0];

describe('GET /admin/restaurants/[id]/qr/download', () => {
  beforeEach(resetDb);

  it('serves the SVG by default, named after the restaurant', async () => {
    const rest = await makeRestaurant();

    const res = await GET(await eventFor(rest.id));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.svg"`
    );
    expect(await res.text()).toBe(qrSvg(`https://test.local/${rest.slug}/vip`));
  });

  it('serves the PNG under ?format=png, on the request origin', async () => {
    const rest = await makeRestaurant();

    const res = await GET(await eventFor(rest.id, '?format=png'));

    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.png"`
    );
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      await qrPng(`https://test.local/${rest.slug}/vip`)
    );
  });

  it('404s for a restaurant that does not exist', async () => {
    const thrown = await thrownBy(async () => GET(await eventFor('no-such-id')));
    expect(thrown?.status).toBe(404);
  });
});
