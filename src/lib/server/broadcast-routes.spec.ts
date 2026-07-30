import type { RequestEvent } from '@sveltejs/kit';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { broadcastActions, listPageData } from './broadcast-routes';
import { findWelcomeCampaign } from './offers';

/**
 * The welcome offer, edited from the campaigns page.
 *
 * Both surfaces reach this through the same factory, differing only in the
 * `resolve` that names the restaurant — so these exercise the factory directly
 * rather than either route.
 */

const REST = { id: '', name: 'Testaurant' };

function actionsFor(resolve: () => Promise<{ id: string; name: string }>) {
  return broadcastActions({
    resolve,
    basePath: () => '/dashboard/testaurant/campaigns',
    campaignId: () => ''
  });
}

function eventWith(description: string) {
  const form = new FormData();
  form.set('description', description);
  return { request: { formData: async () => form } } as unknown as RequestEvent;
}

function saveWelcome(restaurantId: string, description: string) {
  const actions = actionsFor(async () => ({ ...REST, id: restaurantId }));
  return actions.saveWelcome(eventWith(description));
}

describe('editing the welcome offer', () => {
  beforeEach(resetDb);

  it('rewrites the text future guests will receive', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await saveWelcome(rest.id, 'A free tiramisù on your next visit');

    expect((await findWelcomeCampaign(rest.id))?.description).toBe(
      'A free tiramisù on your next visit'
    );
  });

  it('leaves the offer expiry alone', async () => {
    // The regression this test exists for. `ensureWelcomeCampaign` treats an
    // absent `expiryDays` as "don't touch it"; passing an explicit null here
    // would silently reset how long every future welcome offer lasts, and
    // nothing else in the app would notice until an offer expired early.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id); // seeds expiryDays: 14

    await saveWelcome(rest.id, 'Something else entirely');

    expect((await findWelcomeCampaign(rest.id))?.expiryDays).toBe(14);
  });

  it('refuses an empty offer and changes nothing', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    const result = await saveWelcome(rest.id, '   ');

    expect(result).toMatchObject({
      status: 400,
      data: { message: 'Please describe the welcome offer.' }
    });
    // The refusal has to be a refusal, not a blanking.
    expect((await findWelcomeCampaign(rest.id))?.description).toBe(template.description);
  });

  it('writes nothing when the restaurant cannot be resolved', async () => {
    // What a non-member's POST looks like from here: `requireMembership` throws
    // before the action reaches its own body. Asserting the write is behind
    // that call rather than beside it.
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);
    const actions = actionsFor(async () => {
      throw new Error('not yours');
    });

    await expect(actions.saveWelcome(eventWith('Sneaky rewrite'))).rejects.toThrow('not yours');
    expect((await findWelcomeCampaign(rest.id))?.description).toBe(template.description);
  });
});

describe('what the campaigns page is given', () => {
  beforeEach(resetDb);

  it('includes the welcome campaign, and keeps its template out of the library', async () => {
    // The welcome campaign is excluded from `listBroadcasts` by type, and its
    // template from the offer library, because both would break the UI that
    // renders them. The page gets it as its own thing instead — this pins that
    // arrangement, so a future "simplification" of either filter fails here.
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    const data = await listPageData(rest.id);

    expect(data.welcome?.id).toBe(template.id);
    expect(data.welcome?.description).toBe(template.description);
    expect(data.broadcasts).toEqual([]);
    expect(data.templates.map((t) => t.id)).not.toContain(template.id);
  });
});
