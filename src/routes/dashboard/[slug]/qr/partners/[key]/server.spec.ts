import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../tests/support/requests';
import { resetDb } from '../../../../../../tests/support/db';
import { thrownBy } from '../../../../../../tests/support/thrown';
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

const eventFor = async (user: unknown, slug: string, key: string) =>
  (await routeEvent('/dashboard/[slug]/qr/partners/[key]', {
    user,
    params: { slug, key }
  })) as unknown as Parameters<typeof GET>[0];

describe('GET /dashboard/[slug]/qr/partners/[key]', () => {
  beforeEach(resetDb);

  it('serves a member the partner’s PNG, named after the restaurant and the partner', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);
    await makePartner(rest.id, { key: 'barber' });

    const res = await GET(await eventFor(owner, rest.slug, 'barber'));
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

    expect((await thrownBy(async () => GET(await eventFor(owner, mine.slug, 'gym'))))?.status).toBe(
      404
    );
  });

  it('refuses an owner of a different restaurant', async () => {
    const rest = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const stranger = await makeUser();
    await makeMember(stranger.id, elsewhere.id);
    await makePartner(rest.id, { key: 'barber' });

    const thrown = await thrownBy(async () => GET(await eventFor(stranger, rest.slug, 'barber')));

    expect(thrown).not.toBeNull();
    expect(thrown?.status).toBeGreaterThanOrEqual(300);
  });
});
