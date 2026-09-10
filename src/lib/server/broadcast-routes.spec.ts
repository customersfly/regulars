import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { broadcastActions, listPageData } from './broadcast-routes';
import { campaign, offerTemplate } from './db/schema';

/**
 * The campaigns list and the broadcast composer's actions.
 *
 * The route is wiring: every rule these check lives in the factory, reached
 * through the `resolve` that names the restaurant — so these exercise the
 * factory directly rather than the page.
 *
 * Editing an automation's own offer and flipping its channels moved out with
 * the UI that did it; they live in `automation-routes.spec.ts` now.
 */

const REST = {
  id: '',
  name: 'Testaurant',
  timezone: 'America/New_York'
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
    // The row says "N of M clicked", and M must be this automation's offers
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

describe('the partner signs on the list', () => {
  beforeEach(resetDb);

  it('carries one row per sign, with its own figures', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const barber = await makePartner(rest.id, { key: 'main-street-barber', name: 'Barber' });
    await makePartner(rest.id, { key: 'iron-works-gym', name: 'Gym' });
    // Sequential: PGlite is single-connection, so seeding in parallel races.
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: barber.campaign.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: barber.campaign.id });

    const data = await listPageData(rest);

    expect(data.partners.map((p) => p.key)).toEqual(['main-street-barber', 'iron-works-gym']);
    // Two guests joined through the barber's sign and one used their gift.
    expect(data.partners[0]).toMatchObject({ name: 'Barber', issued: 2, clicked: 1, rate: 0.5 });
    // The gym's sign is its own row, and its own zero.
    expect(data.partners[1]).toMatchObject({ name: 'Gym', issued: 0, rate: null });
  });

  it('leaves the welcome and birthday figures alone', async () => {
    // Keyed by type once, which collapsed every sign onto one set of counts.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const sign = await makePartner(rest.id);
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: a.id, campaignId: welcome.id });
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: sign.campaign.id });

    const data = await listPageData(rest);

    expect(data.welcome?.issued).toBe(1);
    expect(data.partners[0].issued).toBe(1);
  });

  it('keeps a sign’s offer out of the library', async () => {
    // In the library it would be an offer a broadcast could attach and an owner
    // could reword — silently rewriting what a printed sign hands out — and
    // deleting it would fail on the RESTRICT foreign key.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const sign = await makePartner(rest.id);

    const data = await listPageData(rest);

    expect(data.templates.map((t) => t.id)).not.toContain(sign.template.id);
  });

  it('is empty for a restaurant with no signs, which is most of them', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect((await listPageData(rest)).partners).toEqual([]);
  });
});
