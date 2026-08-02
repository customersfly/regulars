import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeRestaurant,
  makeTemplate,
  makeWelcome
} from '../../tests/support/seed';
import { broadcastActions, listPageData } from './broadcast-routes';
import { campaign } from './db/schema';
import { findWelcomeCampaign } from './offers';

/**
 * The welcome offer, edited from the campaigns page.
 *
 * Both surfaces reach this through the same factory, differing only in the
 * `resolve` that names the restaurant — so these exercise the factory directly
 * rather than either route.
 */

const REST = { id: '', name: 'Testaurant', timezone: 'America/New_York' };

function actionsFor(resolve: () => Promise<typeof REST>) {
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

function eventPosting(fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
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

    const data = await listPageData(rest);

    expect(data.welcome?.id).toBe(template.id);
    expect(data.welcome?.description).toBe(template.description);
    expect(data.broadcasts).toEqual([]);
    expect(data.templates.map((t) => t.id)).not.toContain(template.id);
  });
});

describe('the wall clocks the composer posts', () => {
  beforeEach(resetDb);

  // Both actions must read the picked time in the restaurant's zone — these
  // pin the stored instants, because the cron (`promoteScheduled`) and the
  // redemption gate compare instants, and an instant misread as UTC sends four
  // hours early in New York.

  function actionsOn(rest: { id: string; name: string; timezone: string }, campaignId: string) {
    return broadcastActions({
      resolve: async () => rest,
      basePath: () => '/dashboard/testaurant/campaigns',
      campaignId: () => campaignId
    });
  }

  async function rowFor(id: string) {
    const db = await testDb();
    const [row] = await db.select().from(campaign).where(eq(campaign.id, id));
    return row;
  }

  it('start schedules at the restaurant reading of the picked time', async () => {
    const rest = await makeRestaurant(); // America/New_York
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);

    const result = await actionsOn(rest, broadcast.id).start(
      eventPosting({ scheduledFor: '2030-08-15T18:00' })
    );

    expect(result).toEqual({ started: true, scheduled: true });
    const row = await rowFor(broadcast.id);
    expect(row.status).toBe('scheduled');
    // 6 PM in New York in August is 22:00 UTC, not 18:00.
    expect(row.scheduledFor?.toISOString()).toBe('2030-08-15T22:00:00.000Z');
  });

  it('save stores an offer end date as the end of that day in the restaurant zone', async () => {
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id);

    const result = await actionsOn(rest, broadcast.id).save(
      eventPosting({
        name: 'Summer special',
        subject: 'A treat for you',
        body: 'Come by this week.',
        templateId: template.id,
        scheduledFor: '',
        offerEndsAt: '2030-08-15'
      })
    );

    expect(result).toEqual({ saved: true });
    const row = await rowFor(broadcast.id);
    // 23:59:59.999 EDT — the instant redemption honours and the email renders
    // as "August 15", not midnight UTC the previous evening.
    expect(row.offerEndsAt?.toISOString()).toBe('2030-08-16T03:59:59.999Z');
  });
});
