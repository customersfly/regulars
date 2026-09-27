import { beforeEach, describe, expect, it } from 'vitest';
import { offerTemplate } from '$lib/server/db/schema';
import { findRow, resetDb, testDb } from '../../../../tests/support/db';
import { routeEvent } from '../../../../tests/support/requests';
import {
  makeAutomation,
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeTemplate,
  makeUser,
  makeWelcome
} from '../../../../tests/support/seed';
import { actions, load } from './+page.server';

type Rest = Awaited<ReturnType<typeof makeRestaurant>>;
type ActionEvent = Parameters<(typeof actions)['addTemplate']>[0];

let admin: Awaited<ReturnType<typeof makeUser>>;

beforeEach(async () => {
  await resetDb();
  admin = await makeUser({ role: 'admin' });
});

const eventFor = (rest: Rest, fields?: Record<string, string>) =>
  routeEvent('/dashboard/[slug]/campaigns', { user: admin, params: { slug: rest.slug }, fields });

const pageOf = async (rest: Rest) =>
  load((await eventFor(rest)) as unknown as Parameters<typeof load>[0]);

const post = async (action: keyof typeof actions, rest: Rest, fields: Record<string, string>) =>
  actions[action]((await eventFor(rest, fields)) as unknown as ActionEvent);

describe('the campaigns list', () => {
  it('shows each automation by its first active offer, with its figures', async () => {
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

    const { automations } = await pageOf(rest);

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

  it('leaves out an automation with every offer retired', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'birthday', {}, [{ retiredAt: new Date() }]);

    expect((await pageOf(rest)).automations.map((a) => a.type)).toEqual(['welcome']);
  });

  it('keeps the automations’ offers out of the library', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);
    const library = await makeTemplate(rest.id, { name: 'Slow Tuesday' });

    expect((await pageOf(rest)).templates.map((t) => t.id)).toEqual([library.id]);
    expect(template.id).not.toBe(library.id);
  });

  it('lists live partner codes with the guests each brought', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const cafe = await makePartner(rest.id, { name: 'Cafe' });
    await makePartner(rest.id, { name: 'Gone', retiredAt: new Date() });
    await makeCustomer(rest.id, { partnerId: cafe.id });

    expect((await pageOf(rest)).partners).toEqual([
      expect.objectContaining({ name: 'Cafe', signups: 1, pdfReady: false })
    ]);
  });
});

describe('the offer library', () => {
  const valid = {
    name: 'Slow Tuesday',
    description: 'A free starter on your next visit',
    promoCode: 'tuesday10'
  };

  it('adds an offer, uppercasing its code, and returns its id for the composer', async () => {
    const rest = await makeRestaurant();

    const result = await post('addTemplate', rest, valid);

    expect(result).toEqual({ templateId: expect.any(String) });
    const { templateId } = result as { templateId: string };
    expect(await findRow(offerTemplate, templateId)).toMatchObject({
      restaurantId: rest.id,
      campaignId: null,
      name: 'Slow Tuesday',
      promoCode: 'TUESDAY10',
      orderingUrl: null
    });
  });

  it('stores the offer’s own link, and refuses one /go could not redirect to', async () => {
    const rest = await makeRestaurant();

    const added = (await post('addTemplate', rest, {
      ...valid,
      orderingUrl: 'https://order.example/items/tiramisu'
    })) as { templateId: string };
    expect((await findRow(offerTemplate, added.templateId)).orderingUrl).toBe(
      'https://order.example/items/tiramisu'
    );

    expect(
      await post('addTemplate', rest, { ...valid, orderingUrl: 'order.example/tiramisu' })
    ).toMatchObject({ status: 400, data: { message: /full http\(s\) address/ } });
  });

  it('refuses a nameless, descriptionless or invalid-code offer, and stores nothing', async () => {
    const rest = await makeRestaurant();

    for (const [fields, message] of [
      [{ ...valid, name: '  ' }, 'Please name the offer.'],
      [{ ...valid, description: '' }, 'Please describe the offer.'],
      [{ ...valid, promoCode: 'X' }, 'Promo codes are 2–16 letters, numbers or dashes.'],
      [{ ...valid, promoCode: 'NO SPACES' }, 'Promo codes are 2–16 letters, numbers or dashes.']
    ] as const) {
      expect(await post('addTemplate', rest, fields)).toMatchObject({
        status: 400,
        data: { message }
      });
    }
    const db = await testDb();
    expect(await db.select().from(offerTemplate)).toEqual([]);
  });

  it('deletes an unused offer, and refuses one a campaign has used', async () => {
    const rest = await makeRestaurant();
    const unused = await makeTemplate(rest.id);
    const used = await makeTemplate(rest.id);
    await makeBroadcast(rest.id, { templateId: used.id });

    expect(await post('removeTemplate', rest, { templateId: unused.id })).toEqual({
      removed: true
    });
    expect(await post('removeTemplate', rest, { templateId: used.id })).toMatchObject({
      status: 400
    });
    expect((await findRow(offerTemplate, used.id)).id).toBe(used.id);
  });

  it('never deletes an automation’s offer, which is retired instead', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    expect(await post('removeTemplate', rest, { templateId: template.id })).toMatchObject({
      status: 400
    });
  });
});
