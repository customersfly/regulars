import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { broadcastActions, listPageData } from './broadcast-routes';
import { campaign, offerTemplate } from './db/schema';

// The route is wiring; every rule lives in the factory, driven here through
// the `resolve` that names the restaurant.

const REST = {
  id: '',
  name: 'Testaurant',
  timezone: 'America/New_York'
};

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
  // A real origin: the SMS budget is measured against the offer URL it will carry.
  return {
    request: { formData: async () => form },
    url: new URL('https://customersfly.com/dashboard/testaurant/campaigns')
  } as unknown as RequestEvent;
}

describe('what the campaigns page is given', () => {
  beforeEach(resetDb);

  it('includes the welcome campaign, and keeps its template out of the library', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    const data = await listPageData(rest);

    expect(data.welcome?.id).toBe(template.id);
    expect(data.welcome?.description).toBe(template.description);
    expect(data.broadcasts).toEqual([]);
    expect(data.templates.map((t) => t.id)).not.toContain(template.id);
  });

  it('carries the counts the row shows, scoped to that campaign', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    // Sequential: PGlite is single-connection, so seeding in parallel races.
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    const c = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: welcome.id });
    await makeOffer({ restaurantId: rest.id, customerId: c.id, campaignId: broadcast.id });

    const data = await listPageData(rest);

    expect(data.welcome).toMatchObject({ issued: 2, clicked: 1, rate: 0.5 });
  });
});

describe('the wall clocks the composer posts', () => {
  beforeEach(resetDb);

  // Pins the stored instant: a wall clock misread as UTC sends four hours
  // early in New York.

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
});

describe('adding an offer to the library', () => {
  beforeEach(resetDb);

  it('stores the offer’s own link, and refuses one /go could not redirect to', async () => {
    const rest = await makeRestaurant();
    const post = (templateOrderingUrl: string) =>
      actionsFor(async () => rest).addTemplate(
        eventPosting({
          templateName: 'Tiramisu night',
          templateDescription: 'A free tiramisù',
          templatePromoCode: '',
          templateOrderingUrl
        })
      );

    const added = (await post('https://order.example/items/tiramisu')) as { templateId: string };
    const db = await testDb();
    const [row] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.id, added.templateId));
    expect(row.orderingUrl).toBe('https://order.example/items/tiramisu');

    const refused = (await post('order.example/tiramisu')) as {
      status: number;
      data: { message: string };
    };
    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('full http(s) address');

    // Empty is the ordinary case and means the restaurant's ordering page.
    const bare = (await post('')) as { templateId: string };
    const [plain] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.id, bare.templateId));
    expect(plain.orderingUrl).toBeNull();
  });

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
      // Uppercased on the way in.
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
      [{ ...valid, templatePromoCode: 'X' }, 'Promo codes are 2–16 letters, numbers or dashes.'],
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
