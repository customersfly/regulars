import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeTemplate,
  makeWelcome
} from '../../tests/support/seed';
import { broadcastActions, listPageData } from './broadcast-routes';
import { campaign, offerTemplate } from './db/schema';

/**
 * The campaigns list and the broadcast composer's actions.
 *
 * Both surfaces reach these through the same factory, differing only in the
 * `resolve` that names the restaurant — so these exercise the factory directly
 * rather than either route.
 *
 * Editing an automation's own offer and flipping its channels moved out with
 * the UI that did it; they live in `automation-routes.spec.ts` now.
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

  it('carries the counts the row shows, scoped to that campaign', async () => {
    // The row says "N of M redeemed", and M must be this automation's offers
    // rather than the restaurant's. A broadcast mints offers against the same
    // restaurant, so an unscoped count reads high on a page about welcomes.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    // Sequential: PGlite is single-connection, so seeding in parallel races.
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    const c = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: welcome.id });
    await makeOffer({ restaurantId: rest.id, customerId: c.id, campaignId: broadcast.id });

    const data = await listPageData(rest);

    expect(data.welcome).toMatchObject({ issued: 2, redeemed: 1 });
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

describe('adding an offer to the library', () => {
  beforeEach(resetDb);

  it('returns the new id, so the composer can select what it just created', async () => {
    const rest = await makeRestaurant();

    const result = await actionsFor(async () => rest).addTemplate(
      eventPosting({
        templateName: 'Slow Tuesday',
        templateDescription: 'A free starter on your next visit',
        templatePromoCode: 'tuesday10'
      })
    );

    expect(result).toEqual({ templateAdded: true, templateId: expect.any(String) });
    const db = await testDb();
    const [row] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.id, (result as { templateId: string }).templateId));
    expect(row).toMatchObject({
      restaurantId: rest.id,
      name: 'Slow Tuesday',
      description: 'A free starter on your next visit',
      // Uppercased on the way in: the code is shown uppercase everywhere, and
      // a mixed-case copy must not read as a different code.
      promoCode: 'TUESDAY10'
    });
  });

  it('stores a blank promo code as null — the message carries the link alone', async () => {
    const rest = await makeRestaurant();

    const result = await actionsFor(async () => rest).addTemplate(
      eventPosting({
        templateName: 'Slow Tuesday',
        templateDescription: 'A free starter on your next visit',
        templatePromoCode: ''
      })
    );

    const db = await testDb();
    const [row] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.id, (result as { templateId: string }).templateId));
    expect(row.promoCode).toBeNull();
  });

  it('rejects a nameless, descriptionless, or invalid-code post', async () => {
    const rest = await makeRestaurant();
    const actions = actionsFor(async () => rest);
    const valid = {
      templateName: 'Slow Tuesday',
      templateDescription: 'A free starter on your next visit',
      templatePromoCode: 'TUESDAY10'
    };

    for (const [fields, message] of [
      [{ ...valid, templateName: '  ' }, 'Please name the offer.'],
      [{ ...valid, templateDescription: '' }, 'Please describe the offer.'],
      [
        { ...valid, templatePromoCode: 'X' },
        'Promo codes are 2–16 letters, numbers or dashes.'
      ],
      [
        { ...valid, templatePromoCode: 'THIS-CODE-IS-FAR-TOO-LONG' },
        'Promo codes are 2–16 letters, numbers or dashes.'
      ],
      [
        { ...valid, templatePromoCode: 'NO SPACES' },
        'Promo codes are 2–16 letters, numbers or dashes.'
      ]
    ] as const) {
      const result = await actions.addTemplate(eventPosting(fields));
      expect(result).toMatchObject({ status: 400, data: { message } });
    }

    const db = await testDb();
    expect(await db.select().from(offerTemplate)).toEqual([]);
  });
});

