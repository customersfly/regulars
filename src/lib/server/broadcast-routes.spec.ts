import type { RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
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

const REST = {
  id: '',
  name: 'Testaurant',
  timezone: 'America/New_York',
  codePrefix: 'TST'
};

// `resolve` stays a closure rather than a plain rest object because one test
// needs it to throw, the way requireMembership does for a non-member.
function actionsFor(resolve: () => Promise<typeof REST>, campaignId = '') {
  return broadcastActions({
    resolve,
    basePath: () => '/dashboard/testaurant/campaigns',
    campaignId: () => campaignId
  });
}

function eventPosting(fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  // The origin is real because the SMS body's budget is measured against the
  // offer URL it will carry, and a preview host is ~35 septets longer than
  // production — the composer has to answer for the deployment it is running on.
  return {
    request: { formData: async () => form },
    url: new URL('https://customersfly.com/dashboard/testaurant/campaigns')
  } as unknown as RequestEvent;
}

function saveWelcome(restaurantId: string, description: string) {
  const actions = actionsFor(async () => ({ ...REST, id: restaurantId }));
  return actions.saveWelcome(eventPosting({ description }));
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

    await expect(
      actions.saveWelcome(eventPosting({ description: 'Sneaky rewrite' }))
    ).rejects.toThrow('not yours');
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

  async function rowFor(id: string) {
    const db = await testDb();
    const [row] = await db.select().from(campaign).where(eq(campaign.id, id));
    return row;
  }

  it('start schedules at the restaurant reading of the picked time', async () => {
    const rest = await makeRestaurant(); // America/New_York
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);

    const result = await actionsFor(async () => rest, broadcast.id).start(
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

    const result = await actionsFor(async () => rest, broadcast.id).save(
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

describe('the automation text switches', () => {
  beforeEach(resetDb);

  async function channelsFor(restaurantId: string, type: 'welcome' | 'birthday') {
    const db = await testDb();
    const [row] = await db
      .select({ channels: campaign.channels, sequence: campaign.sequenceChannels })
      .from(campaign)
      .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)));
    return row;
  }

  it('turns the welcome text off and on again', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'both' });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    expect(await actions.toggleWelcomeText(eventPosting({}))).toEqual({ welcomeTexts: false });
    expect((await channelsFor(rest.id, 'welcome')).channels).toBe('email');

    expect(await actions.toggleWelcomeText(eventPosting({}))).toEqual({ welcomeTexts: true });
    expect((await channelsFor(rest.id, 'welcome')).channels).toBe('both');
  });

  it('keeps the welcome text and the reminder texts on separate switches', async () => {
    // The whole reason `sequenceChannels` is its own column. A welcome text is
    // asked for at the moment a guest hands over their number; a reminder
    // arrives unprompted four days later, and turning one on must not turn the
    // other on.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'both', sequenceChannels: 'email' });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    await actions.toggleSequenceText(eventPosting({}));

    const after = await channelsFor(rest.id, 'welcome');
    expect(after.sequence).toBe('both');
    // ...and the welcome text is exactly where it was.
    expect(after.channels).toBe('both');
  });

  it('switches the birthday text without touching the automation’s own on/off', async () => {
    const db = await testDb();
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    await db.insert(campaign).values({
      restaurantId: rest.id,
      type: 'birthday',
      name: 'Birthday offer',
      templateId: template.id,
      status: 'draft'
    });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    expect(await actions.toggleBirthdayText(eventPosting({}))).toEqual({ birthdayTexts: true });

    const [row] = await db
      .select()
      .from(campaign)
      .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, 'birthday')));
    expect(row.channels).toBe('both');
    // Still a draft: whether it texts and whether it sends at all are two
    // different questions, and this switch answers only the first.
    expect(row.status).toBe('draft');
  });

  it('says so rather than conjuring a campaign that was never provisioned', async () => {
    const rest = await makeRestaurant();
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    const result = await actions.toggleWelcomeText(eventPosting({}));
    expect((result as { status: number }).status).toBe(404);
  });
});
