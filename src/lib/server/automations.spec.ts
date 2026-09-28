import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeAutomation, makeRestaurant, makeWelcome } from '../../tests/support/seed';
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
  beforeEach(resetDb);

  it('starts it with all three, each in its policy’s state, texting', async () => {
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

  it('creates nothing twice, and leaves what exists as it is', async () => {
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
  beforeEach(resetDb);

  it('gives it the birthday and programme it never got, switched off', async () => {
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

  it('restores the seeded, else the first, welcome offer when every one was retired', async () => {
    const db = await testDb();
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

  it('leaves the owner’s wording, and a programme with its reward retired, alone', async () => {
    const db = await testDb();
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
  beforeEach(resetDb);

  it('rewrites the same rows on every run, and brings a retired one back', async () => {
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

  it('retires an offer the set held under an older id, so nothing shows twice', async () => {
    // The production demo's first welcome offer predates the derived ids.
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
  beforeEach(resetDb);

  it('refuses to retire the second-to-last offer twice over', async () => {
    // Written as the interleaving PGlite cannot run: two retires that each read
    // the set before either wrote. The count lives inside the UPDATE.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const [starter, dessert] = templates;
    expect(await automationTemplates(welcome.id)).toHaveLength(2);

    expect(await retireOffer(rest.id, 'welcome', starter.id)).toEqual({ ok: true });
    expect(await retireOffer(rest.id, 'welcome', dessert.id)).toEqual({
      ok: false,
      reason: 'last'
    });
    expect((await findAutomation(rest.id, 'welcome'))?.offers.map((o) => o.id)).toEqual([
      dessert.id
    ]);
  });

  it('keeps a restored offer’s position clear of the live ones', async () => {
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

  it('keeps the promo code when an edit does not mention it, and clears it on null', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id, {}, [{ promoCode: 'WELCOME10' }]);

    await saveOffer(rest.id, 'welcome', template.id, { description: 'Reworded' });
    expect((await firstOf(rest.id, 'welcome'))?.first.promoCode).toBe('WELCOME10');

    await saveOffer(rest.id, 'welcome', template.id, { description: 'Reworded', promoCode: null });
    expect((await firstOf(rest.id, 'welcome'))?.first.promoCode).toBeNull();
  });
});
