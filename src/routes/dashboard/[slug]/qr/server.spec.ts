import { beforeEach, describe, expect, it } from 'vitest';
import { qrPng } from '$lib/server/qr-png';
import { resetDb } from '../../../../tests/support/db';
import { makeMember, makeRestaurant, makeUser } from '../../../../tests/support/seed';
import { GET } from './+server';

/**
 * An endpoint runs no parent load, so its own `requireMembership` call is the
 * only thing between an owner and another restaurant's QR code.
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
    // A real file, not a `data:` URI: Safari ignores `download` on those.
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('encodes the signup page on the origin the request came from', async () => {
    // Not an env var: a code downloaded from a preview has to point at that preview.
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
    // An admin is an owner of every restaurant on this surface.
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
    // The printable assets are the owner's; `requireMembership` draws that line.
    const rest = await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const thrown = await thrownBy(() => GET(eventFor(staff, rest.slug)));

    expect(thrown?.status).toBe(403);
  });
});
