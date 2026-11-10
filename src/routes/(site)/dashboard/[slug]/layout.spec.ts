import { describe, expect } from 'vitest';
import { routeEvent } from '../../../../tests/support/requests';
import { makeMember, makeRestaurant } from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { load } from './+layout.server';

// The child pages (results, settings, campaigns) read the restaurant from here,
// not from their own loads, so what they draw is this load's to get right.

describe('/dashboard/[slug] layout', () => {
  test('hands the pages the restaurant their band draws, paused, with no switcher for one', async ({
    owner
  }) => {
    const rest = await makeRestaurant({ logoKey: 'logo.png', pausedAt: new Date() });
    await makeMember(owner.id, rest.id);
    const event = await routeEvent('/dashboard/[slug]', {
      user: owner,
      params: { slug: rest.slug }
    });

    const data = await load(event as unknown as Parameters<typeof load>[0]);

    expect(data).toMatchObject({
      restaurant: { slug: rest.slug, name: rest.name, logoKey: 'logo.png', paused: true },
      restaurants: [],
      admin: false
    });
  });
});
