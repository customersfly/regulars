import { describe, expect } from 'vitest';
import { offerTemplate, type Restaurant } from '#lib/server/db/schema.js';
import { findRow } from '../../../../tests/support/db';
import { routeEvent, settle } from '../../../../tests/support/requests';
import {
  makeAutomation,
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeTemplate,
  makeWelcome
} from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { actions, load } from './+page.server';

// The library's deletion rules are `deleteTemplate`'s (broadcasts.spec), bar the
// one this route owes AGENTS.md: an automation's offer is retired, never deleted.

const eventFor = (user: unknown, rest: Restaurant, fields?: Record<string, string>) =>
  routeEvent('/dashboard/[slug]/campaigns', { user, params: { slug: rest.slug }, fields });

async function pageOf(user: unknown, rest: Restaurant) {
  return load((await eventFor(user, rest)) as unknown as Parameters<typeof load>[0]);
}

async function addTemplate(user: unknown, rest: Restaurant, fields: Record<string, string>) {
  const event = await eventFor(user, rest, fields);
  return settle(() =>
    actions.addTemplate(event as unknown as Parameters<typeof actions.addTemplate>[0])
  );
}

describe('the campaigns list', () => {
  test('shows each automation by its first active offer, with its figures', async ({ admin }) => {
    const rest = await makeRestaurant();
    // Tied positions fall back to age, the order the issuer uses.
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'Retired', position: 0, retiredAt: new Date() },
      { description: 'First', position: 1 },
      { description: 'Second', position: 1 }
    ]);
    await makeAutomation(rest.id, 'birthday', { status: 'draft', channels: 'both' });
    const broadcast = await makeBroadcast(rest.id);
    for (const [campaignId, clicked] of [
      [welcome.id, true],
      [welcome.id, false],
      [broadcast.id, true]
    ] as const) {
      const guest = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId },
        clicked ? { clickedAt: new Date() } : {}
      );
    }

    const { automations } = await pageOf(admin, rest);

    expect(automations.find((a) => a.type === 'welcome')).toMatchObject({
      description: 'First',
      offerCount: 2,
      status: 'active',
      issued: 2,
      clicked: 1,
      used: 1,
      rate: 0.5
    });
    expect(automations.find((a) => a.type === 'birthday')).toMatchObject({
      status: 'draft',
      channels: 'both',
      issued: 0,
      rate: null
    });
  });

  test('leaves out an automation with every offer retired', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'birthday', {}, [{ retiredAt: new Date() }]);

    expect((await pageOf(admin, rest)).automations.map((a) => a.type)).toEqual(['welcome']);
  });

  test('keeps the automations’ offers out of the library', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const library = await makeTemplate(rest.id, { name: 'Slow Tuesday' });

    expect((await pageOf(admin, rest)).templates.map((t) => t.id)).toEqual([library.id]);
  });

  test('lists live partner codes with the guests each brought', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const cafe = await makePartner(rest.id, { name: 'Cafe' });
    await makePartner(rest.id, { name: 'Gone', retiredAt: new Date() });
    await makeCustomer(rest.id, { partnerId: cafe.id });

    expect((await pageOf(admin, rest)).partners).toEqual([
      expect.objectContaining({ name: 'Cafe', signups: 1, pdfReady: false })
    ]);
  });
});

describe('adding to the offer library', () => {
  const VALID = {
    name: 'Slow Tuesday',
    description: 'A free starter on your next visit',
    promoCode: 'tuesday10'
  };

  test('adds an offer, uppercasing its code, and returns its id for the composer', async ({
    admin
  }) => {
    const rest = await makeRestaurant();

    const outcome = await addTemplate(admin, rest, VALID);

    expect(outcome).toEqual({
      kind: 'data',
      status: 200,
      data: { templateId: expect.any(String) }
    });
    const { templateId } = (outcome as { data: { templateId: string } }).data;
    expect(await findRow(offerTemplate, templateId)).toMatchObject({
      restaurantId: rest.id,
      campaignId: null,
      name: 'Slow Tuesday',
      promoCode: 'TUESDAY10',
      orderingUrl: null
    });
  });

  test('stores the offer’s own link, and refuses one /go could not redirect to', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    const link = 'https://order.example/items/tiramisu';

    const added = await addTemplate(admin, rest, { ...VALID, orderingUrl: link });
    const refused = await addTemplate(admin, rest, {
      ...VALID,
      orderingUrl: 'order.example/tiramisu'
    });

    const { templateId } = (added as { data: { templateId: string } }).data;
    expect((await findRow(offerTemplate, templateId)).orderingUrl).toBe(link);
    expect(refused).toMatchObject({ kind: 'fail', status: 400 });
  });

  test('refuses a nameless, descriptionless or badly coded offer, and stores nothing', async ({
    db,
    admin
  }) => {
    const rest = await makeRestaurant();

    // One per check: the route's own name check, then `offerFromForm`'s two.
    for (const fields of [
      { ...VALID, name: '  ' },
      { ...VALID, description: '' },
      { ...VALID, promoCode: 'NO SPACES' }
    ]) {
      expect(await addTemplate(admin, rest, fields)).toMatchObject({ kind: 'fail', status: 400 });
    }
    expect(await db.select().from(offerTemplate)).toEqual([]);
  });
});

describe('removing from the offer library', () => {
  test('never deletes an automation’s offer, which is retired instead', async ({ admin }) => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);
    const event = await eventFor(admin, rest, { templateId: template.id });

    const outcome = await settle(() =>
      actions.removeTemplate(event as unknown as Parameters<typeof actions.removeTemplate>[0])
    );

    expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
    expect((await findRow(offerTemplate, template.id))?.id).toBe(template.id);
  });
});
