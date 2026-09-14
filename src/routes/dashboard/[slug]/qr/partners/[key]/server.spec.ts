import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../../../../tests/support/db';
import {
  makeMember,
  makePartner,
  makeRestaurant,
  makeUser
} from '../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * An endpoint runs no parent load, so the dashboard layout's guard does not
 * cover this route: `requireMembership` inside it is the only thing between an
 * owner and another restaurant's partner codes, and the key is looked up inside
 * the restaurant that call returned.
 */

const eventFor = (user: unknown, slug: string, key: string) =>
  ({
    locals: { user },
    params: { slug, key },
    url: new URL(`https://test.local/dashboard/${slug}/qr/partners/${key}`)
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

describe('GET /dashboard/[slug]/qr/partners/[key]', () => {
  beforeEach(resetDb);

  it('serves a member the partner’s PNG, named after the restaurant and the partner', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);
    await makePartner(rest.id, { key: 'barber' });

    const res = await GET(eventFor(owner, rest.slug, 'barber'));
    const body = new Uint8Array(await res.arrayBuffer());

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-barber-signup-qr.png"`
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('404s another restaurant’s key, even for a member of this one', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);
    await makePartner(theirs.id, { key: 'gym' });

    expect((await thrownBy(() => GET(eventFor(owner, mine.slug, 'gym'))))?.status).toBe(404);
  });

  it('refuses an owner of a different restaurant', async () => {
    const rest = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const stranger = await makeUser();
    await makeMember(stranger.id, elsewhere.id);
    await makePartner(rest.id, { key: 'barber' });

    const thrown = await thrownBy(() => GET(eventFor(stranger, rest.slug, 'barber')));

    expect(thrown).not.toBeNull();
    expect(thrown?.status).toBeGreaterThanOrEqual(300);
  });
});
