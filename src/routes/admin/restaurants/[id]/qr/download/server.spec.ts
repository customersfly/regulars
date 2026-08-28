import { beforeEach, describe, expect, it } from 'vitest';
import { qrPng } from '$lib/server/qr-png';
import { qrSvg } from '$lib/server/qr';
import { resetDb } from '../../../../../../tests/support/db';
import { makeRestaurant } from '../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * The admin QR download. Auth is the /admin hooks guard, so what this file
 * pins is the files themselves: which format each URL serves, that the
 * filename names the restaurant, and that the code encodes the signup page on
 * the origin the request came from.
 */

const eventFor = (id: string, query = '') =>
  ({
    params: { id },
    url: new URL(`https://test.local/admin/restaurants/${id}/qr/download${query}`)
  }) as unknown as Parameters<typeof GET>[0];

/** SvelteKit's `error` throws; this reads what it threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number };
  }
}

describe('GET /admin/restaurants/[id]/qr/download', () => {
  beforeEach(resetDb);

  it('serves the SVG by default, named after the restaurant', async () => {
    const rest = await makeRestaurant();

    const res = await GET(eventFor(rest.id));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.svg"`
    );
    expect(await res.text()).toBe(qrSvg(`https://test.local/${rest.slug}/vip`));
  });

  it('serves the PNG under ?format=png, on the request origin', async () => {
    const rest = await makeRestaurant();

    const res = await GET(eventFor(rest.id, '?format=png'));

    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.png"`
    );
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      await qrPng(`https://test.local/${rest.slug}/vip`)
    );
  });

  it('404s for a restaurant that does not exist', async () => {
    const thrown = await thrownBy(() => GET(eventFor('no-such-id')));
    expect(thrown?.status).toBe(404);
  });
});
