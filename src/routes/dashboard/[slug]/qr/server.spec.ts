import { beforeEach, describe, expect, it } from 'vitest';
import { qrPng } from '$lib/server/qr-png';
import { resetDb } from '../../../../tests/support/db';
import {
  makeMember,
  makePartner,
  makeRestaurant,
  makeUser
} from '../../../../tests/support/seed';
import { GET } from './+server';

/**
 * An endpoint runs no parent load, so the dashboard layout's guard does not
 * cover this route: the `requireMembership` call inside it is the only thing
 * between an owner and another restaurant's QR code. Nothing else in the suite
 * would notice if it went missing, which is what this file is for.
 */

const eventFor = (user: unknown, slug: string) =>
  ({
    locals: { user },
    params: { slug },
    url: new URL(`https://test.local/dashboard/${slug}/qr`)
  }) as unknown as Parameters<typeof GET>[0];

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

describe('GET /dashboard/[slug]/qr', () => {
  beforeEach(resetDb);

  it('serves a member a PNG named after their restaurant', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const res = await GET(eventFor(owner, rest.slug));
    const body = new Uint8Array(await res.arrayBuffer());

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.png"`
    );
    // A real file rather than a `data:` URI on the page, because Safari ignores
    // an anchor's `download` for those and navigates instead.
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('encodes the signup page on the origin the request came from', async () => {
    // Not an env var: the code an owner downloads from a preview has to point at
    // that preview, and the one downloaded from production at production.
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const res = await GET(eventFor(owner, rest.slug));

    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      await qrPng(`https://test.local/${rest.slug}/vip`)
    );
  });

  it("refuses another restaurant's code", async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);

    const thrown = await thrownBy(() => GET(eventFor(owner, theirs.slug)));

    expect(thrown?.status).toBe(404);
  });

  it('serves an admin any restaurant, membership or not', async () => {
    // An admin is an owner of every restaurant on this surface (decisions.md §38).
    const rest = await makeRestaurant();
    const admin = await makeUser({ role: 'admin' });

    const res = await GET(eventFor(admin, rest.slug));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.png"`
    );
  });

  it('sends a signed-out visitor to the login page', async () => {
    const rest = await makeRestaurant();

    const thrown = await thrownBy(() => GET(eventFor(undefined, rest.slug)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
  });

  it('is not for the staff login', async () => {
    // Staff hold a password on a shared device; the printable assets are the
    // owner's, and `requireMembership` is where that line is drawn.
    const rest = await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const thrown = await thrownBy(() => GET(eventFor(staff, rest.slug)));

    expect(thrown?.status).toBe(403);
  });
});

describe('a partner sign’s own code', () => {
  beforeEach(resetDb);

  /** A member of a restaurant that has one sign. */
  async function ownerWithSign(key = 'main-street-barber', over: Record<string, unknown> = {}) {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);
    await makePartner(rest.id, { key, ...over });
    return { rest, owner };
  }

  const withPartner = (user: unknown, slug: string, key: string) =>
    ({
      locals: { user },
      params: { slug },
      url: new URL(`https://test.local/dashboard/${slug}/qr?partner=${key}`)
    }) as unknown as Parameters<typeof GET>[0];

  it('encodes the sign’s page and names the file after it', async () => {
    const { rest, owner } = await ownerWithSign();

    const res = await GET(withPartner(owner, rest.slug, 'main-street-barber'));
    const body = new Uint8Array(await res.arrayBuffer());

    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-main-street-barber-signup-qr.png"`
    );
    expect(body).toEqual(
      await qrPng(`https://test.local/${rest.slug}/vip/main-street-barber`)
    );
  });

  it('still serves a sign that has been switched off', async () => {
    const { rest, owner } = await ownerWithSign('between-seasons', { status: 'draft' });

    expect((await GET(withPartner(owner, rest.slug, 'between-seasons'))).status).toBe(200);
  });

  it('404s an address that names no sign, rather than printing a dead code', async () => {
    const { rest, owner } = await ownerWithSign();

    expect((await thrownBy(() => GET(withPartner(owner, rest.slug, 'nobody'))))?.status).toBe(404);
  });

  it('never serves another restaurant’s sign', async () => {
    const { rest, owner } = await ownerWithSign();
    const theirs = await makeRestaurant();
    await makePartner(theirs.id, { key: 'theirs' });

    expect((await thrownBy(() => GET(withPartner(owner, rest.slug, 'theirs'))))?.status).toBe(404);
  });
});
