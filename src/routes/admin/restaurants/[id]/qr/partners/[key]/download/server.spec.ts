import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../../../tests/support/requests';
import { qrSvg } from '$lib/server/qr';
import { setPartnerRetired } from '$lib/server/partners';
import { resetDb } from '../../../../../../../../tests/support/db';
import { thrownBy } from '../../../../../../../../tests/support/thrown';
import { makePartner, makeRestaurant, makeUser } from '../../../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * One partner code's downloadable QR. Auth is the /admin hooks guard, so what
 * this pins is the file: which format each URL serves, that the filename names
 * the partner as well as the restaurant, and that the code encodes the signup
 * page with this partner's key on the origin the request came from — a wrong
 * URL here is a code printed for a window that credits nobody.
 */

const eventFor = async (id: string, key: string, query = '') =>
  (await routeEvent('/admin/restaurants/[id]/qr/partners/[key]/download', {
    user: await makeUser({ role: 'admin' }),
    params: { id, key },
    path: `/admin/restaurants/${id}/qr/partners/${key}/download${query}`
  })) as unknown as Parameters<typeof GET>[0];

beforeEach(resetDb);

describe('a partner code QR download', () => {
  it('serves the SVG by default, encoding the signup page with the partner’s key', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'main-street-barber' });

    const res = await GET(await eventFor(rest.id, 'main-street-barber'));

    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    expect(res.headers.get('content-disposition')).toContain(
      `${rest.slug}-main-street-barber-signup-qr.svg`
    );
    expect(await res.text()).toBe(
      qrSvg(`https://test.local/${rest.slug}/vip?via=main-street-barber`)
    );
  });

  it('serves a PNG on request, for the design tools that refuse SVG', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'iron-works-gym' });

    const res = await GET(await eventFor(rest.id, 'iron-works-gym', '?format=png'));

    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toContain(
      `${rest.slug}-iron-works-gym-signup-qr.png`
    );
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it('still serves a retired partner, whose code still credits it', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'between-seasons' });
    await setPartnerRetired(rest.id, 'between-seasons', true);

    expect((await GET(await eventFor(rest.id, 'between-seasons'))).status).toBe(200);
  });

  it('404s a key that names no partner, or another restaurant’s', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makePartner(theirs.id, { key: 'theirs' });

    expect((await thrownBy(async () => GET(await eventFor(mine.id, 'nobody'))))?.status).toBe(404);
    expect((await thrownBy(async () => GET(await eventFor(mine.id, 'theirs'))))?.status).toBe(404);
  });
});
