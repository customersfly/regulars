import { beforeEach, describe, expect, it } from 'vitest';
import { qrSvg } from '$lib/server/qr';
import { resetDb } from '../../../../../../../tests/support/db';
import { makePartner, makeRestaurant } from '../../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * One partner sign's downloadable code. Auth is the /admin hooks guard, so what
 * this pins is the file itself: which format each URL serves, that the filename
 * names the sign as well as the restaurant, and that the code encodes the
 * sign's own page on the origin the request came from — a wrong URL here is a
 * code printed for a window that opens the wrong page.
 */

const eventFor = (id: string, key: string, query = '') =>
  ({
    params: { id, key },
    url: new URL(`https://test.local/admin/restaurants/${id}/partners/${key}/qr${query}`)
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

beforeEach(resetDb);

describe('a partner sign QR download', () => {
  it('serves the SVG by default, encoding the sign’s own page', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'main-street-barber' });

    const res = await GET(eventFor(rest.id, 'main-street-barber'));
    const body = await res.text();

    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    expect(res.headers.get('content-disposition')).toContain(
      `${rest.slug}-main-street-barber-signup-qr.svg`
    );
    expect(body).toBe(qrSvg(`https://test.local/${rest.slug}/vip/main-street-barber`));
  });

  it('serves a PNG on request, for the design tools that refuse SVG', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'iron-works-gym' });

    const res = await GET(eventFor(rest.id, 'iron-works-gym', '?format=png'));

    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toContain(
      `${rest.slug}-iron-works-gym-signup-qr.png`
    );
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it('still serves a sign that has been switched off', async () => {
    // The sign exists and its URL still works — it leads to the ordinary
    // signup page — so reprinting or filing the artwork is ordinary work.
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'between-seasons', status: 'draft' });

    const res = await GET(eventFor(rest.id, 'between-seasons'));

    expect(res.status).toBe(200);
  });

  it('404s an address that names no sign', async () => {
    const rest = await makeRestaurant();

    expect((await thrownBy(() => GET(eventFor(rest.id, 'nobody'))))?.status).toBe(404);
  });

  it('404s a sign belonging to another restaurant', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makePartner(theirs.id, { key: 'theirs' });

    expect((await thrownBy(() => GET(eventFor(mine.id, 'theirs'))))?.status).toBe(404);
  });
});
