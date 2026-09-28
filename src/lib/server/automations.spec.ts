import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { testDb } from '../../tests/support/db';
import { makeAutomation, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { campaign, offerTemplate } from './db/schema';
import {
  automationRow,
  automationTemplates,
  ensureAutomations,
  findAutomation,
  restoreOffer,
  retireOffer,
  saveOffer,
  writeSeedOffers
} from './automations';

/** Every campaign and offer of a restaurant, as the rows stand. */
async function rowsOf(restaurantId: string) {
  const db = await testDb();
  return {
    campaigns: await db.select().from(campaign).where(eq(campaign.restaurantId, restaurantId)),
    offers: await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, restaurantId))
  };
}

const firstOf = async (restaurantId: string, type: 'welcome' | 'birthday' | 'referral') => {
  const found = await findAutomation(restaurantId, type);
  return found && { ...found, first: found.offers[0] };
};

describe('ensureAutomations, creating a restaurant', () => {
  test('starts it with all three, each in its policy’s state, texting', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await ensureAutomations(rest.id, { description: 'A free starter', promoCode: 'HELLO' });

    expect(await firstOf(rest.id, 'welcome')).toMatchObject({
      status: 'active',
      channels: 'both',
      // The schema's stage defaults: reviews text, reminders do not.
      reminderChannels: 'email',
      reviewChannels: 'both',
      first: { description: 'A free starter', promoCode: 'HELLO' }
    });
    // The birthday opens on the welcome's words, without its code.
    expect(await firstOf(rest.id, 'birthday')).toMatchObject({
      status: 'active',
      channels: 'both',
      first: { description: 'A free starter', promoCode: null }
    });
    // Ready but off: the restaurant has to honour the reward.
    expect(await firstOf(rest.id, 'referral')).toMatchObject({
      status: 'draft',
      channels: 'both',
      first: { description: '$5 off $15' }
    });
  });

  test('creates nothing twice, and leaves what exists as it is', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await ensureAutomations(rest.id, { description: 'First', promoCode: null });
    await ensureAutomations(rest.id, { description: 'Second', promoCode: 'NEW' });

    const { campaigns, offers } = await rowsOf(rest.id);
    expect(campaigns).toHaveLength(3);
    expect(offers).toHaveLength(3);
    expect((await firstOf(rest.id, 'welcome'))?.first).toMatchObject({
      description: 'First',
      promoCode: null
    });
  });
});

describe('ensureAutomations, repairing a restaurant', () => {
  test('gives it the birthday and programme it never got, switched off', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'A free starter', promoCode: 'HELLO' }]);

    await ensureAutomations(rest.id);

    expect(await firstOf(rest.id, 'birthday')).toMatchObject({
      status: 'draft',
      first: { description: 'A free starter', promoCode: null }
    });
    expect(await firstOf(rest.id, 'referral')).toMatchObject({
      status: 'draft',
      first: { description: '$5 off $15' }
    });
  });

  test('restores the seeded, else the first, welcome offer when every one was retired', async ({
    db
  }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, welcome.id));
    expect(await findAutomation(rest.id, 'welcome')).toBeUndefined();

    await ensureAutomations(rest.id);

    expect((await findAutomation(rest.id, 'welcome'))?.offers.map((o) => o.description)).toEqual([
      'A free starter'
    ]);
  });

  test('leaves the owner’s wording, and a programme with its reward retired, alone', async ({
    db
  }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'birthday', { status: 'active' }, [{ description: 'Mine' }]);
    const { campaign: programme } = await makeAutomation(rest.id, 'referral');
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, programme.id));

    await ensureAutomations(rest.id);

    expect(await firstOf(rest.id, 'birthday')).toMatchObject({
      status: 'active',
      first: { description: 'Mine' }
    });
    expect(await automationRow(rest.id, 'referral')).toBeDefined();
    expect(await findAutomation(rest.id, 'referral')).toBeUndefined();
  });
});

describe('writeSeedOffers, the demo’s code-defined offers', () => {
  test('rewrites the same rows on every run, and brings a retired one back', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    await ensureAutomations(rest.id, { description: 'Old', promoCode: null });
    await writeSeedOffers(rest.id, 'welcome', [
      { description: 'Tiramisù', promoCode: 'TIRAMISU' },
      { description: 'Prosecco' }
    ]);
    const [, second] = (await findAutomation(rest.id, 'welcome'))!.offers;
    await retireOffer(rest.id, 'welcome', second.id);

    await writeSeedOffers(rest.id, 'welcome', [
      { description: 'Tiramisù, reworded', promoCode: 'TIRAMISU' },
      { description: 'Prosecco' }
    ]);

    expect(
      (await findAutomation(rest.id, 'welcome'))?.offers.map((o) => [o.description, o.promoCode])
    ).toEqual([
      ['Tiramisù, reworded', 'TIRAMISU'],
      ['Prosecco', null]
    ]);
    expect((await rowsOf(rest.id)).offers).toHaveLength(4);
  });

  test('retires an offer the set held under an older id, so nothing shows twice', async ({
    db: _db
  }) => {
    // Guards #151: the production demo's first welcome offer predates the derived ids.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [{ description: 'Tiramisù' }]);

    await writeSeedOffers(rest.id, 'welcome', [
      { description: 'Tiramisù', promoCode: 'TIRAMISU' },
      { description: 'Prosecco' }
    ]);

    const offers = (await findAutomation(rest.id, 'welcome'))!.offers;
    expect(offers.map((o) => o.description)).toEqual(['Tiramisù', 'Prosecco']);
    expect(offers.every((o) => o.id.startsWith(welcome.id))).toBe(true);
  });
});

describe('an automation’s offer set', () => {
  test('lets only one of two racing retires take the second-to-last offer', async ({ db: _db }) => {
    // Both retires read the set of two before either writes, so a check made
    // before the write would pass for both and leave the set empty. The count
    // inside the UPDATE is what refuses the second.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const [starter, dessert] = templates;

    const results = await Promise.all([
      retireOffer(rest.id, 'welcome', starter.id),
      retireOffer(rest.id, 'welcome', dessert.id)
    ]);

    expect(results).toContainEqual({ ok: true });
    expect(results).toContainEqual({ ok: false, reason: 'last' });
    expect(await automationTemplates(welcome.id)).toHaveLength(1);
  });

  test('keeps a restored offer’s position clear of the live ones', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);

    await retireOffer(rest.id, 'welcome', templates[0].id);
    await restoreOffer(rest.id, 'welcome', templates[0].id);

    const positions = (await automationTemplates(welcome.id)).map((t) => t.position);
    expect(new Set(positions).size).toBe(3);
  });

  test('keeps the promo code when an edit does not mention it, and clears it on null', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id, {}, [{ promoCode: 'WELCOME10' }]);

    await saveOffer(rest.id, 'welcome', template.id, { description: 'Reworded' });
    expect((await firstOf(rest.id, 'welcome'))?.first.promoCode).toBe('WELCOME10');

    await saveOffer(rest.id, 'welcome', template.id, { description: 'Reworded', promoCode: null });
    expect((await firstOf(rest.id, 'welcome'))?.first.promoCode).toBeNull();
  });
});
