import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../tests/support/db';
import { makeMember, makeRestaurant, makeUser } from '../../../tests/support/seed';
import { load } from './+layout.server';

// The child pages (results, settings, campaigns) read the restaurant from here,
// not from their own loads, so what they draw is this load's to get right.

function eventFor(user: unknown, slug: string) {
  return {
    locals: { user },
    params: { slug },
    url: new URL(`https://test.local/dashboard/${slug}`)
  } as unknown as Parameters<typeof load>[0];
}

type Loaded = {
  restaurant: { slug: string; name: string; logoKey: string | null; paused: boolean };
};

describe('/dashboard/[slug] layout', () => {
  beforeEach(resetDb);

  it('hands the pages the restaurant their band and headings draw', async () => {
    const rest = await makeRestaurant({ logoKey: 'logo.png' });
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const data = (await load(eventFor(owner, rest.slug))) as Loaded;

    expect(data.restaurant).toMatchObject({
      slug: rest.slug,
      name: rest.name,
      logoKey: 'logo.png',
      paused: false
    });
  });

  it('reports a paused restaurant as paused, which sends nothing whatever a campaign says', async () => {
    const rest = await makeRestaurant({ pausedAt: new Date() });
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const data = (await load(eventFor(owner, rest.slug))) as Loaded;

    expect(data.restaurant.paused).toBe(true);
  });
});
