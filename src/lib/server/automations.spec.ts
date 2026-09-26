import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeAutomation, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { campaign, offerTemplate } from './db/schema';
import {
  addOffer,
  automationRow,
  automationTemplates,
  findAutomation,
  provisionAutomations,
  repairAutomations,
  restoreOffer,
  retireOffer,
  saveOffer,
  switchAutomation,
  upsertAutomation
} from './automations';

describe('upsertAutomation, for a welcome', () => {
  beforeEach(resetDb);

  it('creates the campaign and its template together', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'A free starter' });

    const found = await findAutomation(rest.id, 'welcome');
    expect(found?.description).toBe('A free starter');
  });

  it('creates it on both channels, so a new restaurant texts like every other', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'A free starter' });

    expect((await findAutomation(rest.id, 'welcome'))?.channels).toBe('both');
  });

  it('starts review texts on and reminder texts off', async () => {
    // `upsertAutomation` never writes the stage columns, so this pins the schema's defaults.
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'A free starter' });

    const found = await findAutomation(rest.id, 'welcome');
    expect(found?.reminderChannels).toBe('email');
    expect(found?.reviewChannels).toBe('both');
  });

  it('still lets a caller ask for something else', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', {
      description: 'A free starter',
      channels: 'email'
    });

    expect((await findAutomation(rest.id, 'welcome'))?.channels).toBe('email');
  });

  it('edits the text in place rather than creating a second campaign', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'First' });
    await upsertAutomation(rest.id, 'welcome', { description: 'Second' });

    const db = await testDb();
    expect(await db.select().from(campaign).where(eq(campaign.restaurantId, rest.id))).toHaveLength(
      1
    );
    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe('Second');
  });

  it('keeps the promo code when the caller does not mention it', async () => {
    // `promoCode ?? null` would wipe it on every save that omits the field.
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'First', promoCode: 'WELCOME10' });
    await upsertAutomation(rest.id, 'welcome', { description: 'Second' });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.promoCode).toBe('WELCOME10');
  });

  it('clears the promo code when the caller explicitly passes null', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'First', promoCode: 'WELCOME10' });
    await upsertAutomation(rest.id, 'welcome', { description: 'First', promoCode: null });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.promoCode).toBeNull();
  });

  it('leaves no orphaned template when it loses the race to create', async () => {
    // The loser finds the winner's campaign and writes its text onto that set's
    // first offer; it never makes a template of its own.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await upsertAutomation(rest.id, 'welcome', { description: 'Applied anyway' });

    const db = await testDb();
    const templates = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(templates).toHaveLength(1);
    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe('Applied anyway');
  });
});

describe('upsertAutomation, for a birthday', () => {
  beforeEach(resetDb);

  it('creates it sending, so provisioning needs no second visit', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'birthday', { description: 'A free dessert' });

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      description: 'A free dessert',
      status: 'active'
    });
  });

  it('creates it on both channels, like the welcome offer', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'birthday', { description: 'A free dessert' });

    expect((await findAutomation(rest.id, 'birthday'))?.channels).toBe('both');
  });

  it('honours a caller that asks for a draft, without touching an existing row', async () => {
    // `statusOnCreate` is a statement about creation alone, or the admin
    // self-heal would switch off an automation an owner turned on.
    const gap = await makeRestaurant();
    await upsertAutomation(gap.id, 'birthday', {
      description: 'Filled in',
      statusOnCreate: 'draft'
    });
    expect((await findAutomation(gap.id, 'birthday'))?.status).toBe('draft');

    const live = await makeRestaurant();
    await upsertAutomation(live.id, 'birthday', { description: 'Provisioned' });
    await upsertAutomation(live.id, 'birthday', {
      description: 'Reworded',
      statusOnCreate: 'draft'
    });

    expect(await findAutomation(live.id, 'birthday')).toMatchObject({
      description: 'Reworded',
      status: 'active'
    });
  });

  it('leaves a switched-off campaign off when its text is edited', async () => {
    // The demo's code-defined config goes through here on every start; rewriting
    // status would restart a stopped automation.
    const db = await testDb();
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'birthday', { description: 'First' });
    await db
      .update(campaign)
      .set({ status: 'draft' })
      .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, 'birthday')));

    await upsertAutomation(rest.id, 'birthday', { description: 'Second' });

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      description: 'Second',
      status: 'draft'
    });
  });

  it('sits alongside the welcome campaign rather than replacing it', async () => {
    const rest = await makeRestaurant();
    await upsertAutomation(rest.id, 'welcome', { description: 'A free starter' });
    await upsertAutomation(rest.id, 'birthday', { description: 'A free dessert' });

    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe('A free starter');
    expect((await findAutomation(rest.id, 'birthday'))?.description).toBe('A free dessert');
  });
});

describe('an automation’s offer set', () => {
  beforeEach(resetDb);

  /** The active set's descriptions, in the order a guest is shown them. */
  async function setOf(restaurantId: string) {
    const found = await findAutomation(restaurantId, 'welcome');
    return (found?.offers ?? []).map((o) => o.description);
  }

  it('refuses to retire the second-to-last offer twice over', async () => {
    // PGlite is single-connection, so this is written as the interleaving: two
    // retires that each read the set before either wrote. The count lives
    // inside the UPDATE, so the second is refused.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const [starter, dessert] = templates;

    expect(await automationTemplates(welcome.id)).toHaveLength(2);
    expect(await automationTemplates(welcome.id)).toHaveLength(2);

    const a = await retireOffer(rest.id, 'welcome', starter.id);
    const b = await retireOffer(rest.id, 'welcome', dessert.id);

    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: false, reason: 'last' });
    expect(await setOf(rest.id)).toEqual(['A free dessert']);
  });

  it('lets upsertAutomation send again after every offer is somehow retired', async () => {
    // The recovery path for the residual race above: the seed template's id is
    // derived from the campaign's, so there is a row to un-retire.
    const db = await testDb();
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, welcome.id));

    // A campaign that can issue nothing reads as absent.
    expect(await findAutomation(rest.id, 'welcome')).toBeUndefined();

    await upsertAutomation(rest.id, 'welcome', { description: 'A free tiramisù' });

    expect(await setOf(rest.id)).toEqual(['A free tiramisù']);
  });

  it('cannot reach another restaurant’s offer by its id', async () => {
    // Every writer resolves the set from the restaurant and type it is handed,
    // so a template id posted from another restaurant's page matches nothing.
    const mine = await makeRestaurant();
    await makeWelcome(mine.id);
    const theirs = await makeRestaurant();
    const { templates } = await makeWelcome(theirs.id, {}, [{ description: 'Theirs' }]);

    expect(await saveOffer(mine.id, 'welcome', templates[0].id, { description: 'Sneaky' })).toEqual(
      { ok: false, reason: 'missing' }
    );
    expect(await retireOffer(mine.id, 'welcome', templates[0].id)).toEqual({
      ok: false,
      reason: 'missing'
    });
    expect(await setOf(theirs.id)).toEqual(['Theirs']);
  });

  it('refuses an edit to an automation the restaurant does not have', async () => {
    const rest = await makeRestaurant();
    expect(await addOffer(rest.id, 'birthday', { description: 'A cake' })).toEqual({
      ok: false,
      reason: 'no-campaign'
    });
  });

  it('holds a single-offer automation to one offer, below any route', async () => {
    const rest = await makeRestaurant();
    await makeAutomation(rest.id, 'birthday');
    await makeAutomation(rest.id, 'referral');

    expect(await addOffer(rest.id, 'birthday', { description: 'A second cake' })).toEqual({
      ok: false,
      reason: 'cap'
    });
    expect(await addOffer(rest.id, 'referral', { description: 'A second reward' })).toEqual({
      ok: false,
      reason: 'cap'
    });
  });

  it('lets a welcome grow to five offers and no further', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    for (let i = 2; i <= 5; i++) {
      expect(await addOffer(rest.id, 'welcome', { description: `Gift ${i}` })).toEqual({
        ok: true
      });
    }
    expect(await addOffer(rest.id, 'welcome', { description: 'Gift 6' })).toEqual({
      ok: false,
      reason: 'cap'
    });
  });

  it('keeps a retired offer’s position clear of the live ones', async () => {
    // Restore puts it past the highest position in the whole set.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);

    await retireOffer(rest.id, 'welcome', templates[0].id);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third']);

    await restoreOffer(rest.id, 'welcome', templates[0].id);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third', 'First']);

    const positions = (await automationTemplates(welcome.id)).map((t) => t.position);
    expect(new Set(positions).size).toBe(3);
  });
});

describe('switching an automation', () => {
  beforeEach(resetDb);

  it('never switches a welcome off', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    expect(await switchAutomation(rest.id, 'welcome')).toEqual({ ok: false, reason: 'always-on' });
  });

  it('flips a birthday from its stored state', async () => {
    const rest = await makeRestaurant();
    await makeAutomation(rest.id, 'birthday');
    expect(await switchAutomation(rest.id, 'birthday')).toEqual({ ok: true, active: false });
    expect(await switchAutomation(rest.id, 'birthday')).toEqual({ ok: true, active: true });
  });
});

describe('provisionAutomations', () => {
  beforeEach(resetDb);

  it('starts a restaurant with all three, each in its policy’s state', async () => {
    const rest = await makeRestaurant();
    await provisionAutomations(rest.id, { description: 'A free starter', promoCode: 'HELLO' });

    expect(await findAutomation(rest.id, 'welcome')).toMatchObject({
      status: 'active',
      description: 'A free starter',
      promoCode: 'HELLO'
    });
    // The birthday opens on the welcome's words, without its code.
    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'active',
      description: 'A free starter',
      promoCode: null
    });
    // Ready but off: the restaurant has to honour the reward.
    expect(await findAutomation(rest.id, 'referral')).toMatchObject({
      status: 'draft',
      description: '$5 off $15'
    });
  });
});

describe('repairAutomations', () => {
  beforeEach(resetDb);

  it('gives a restaurant the birthday and programme it never got, switched off', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'A free starter', promoCode: 'HELLO' }]);

    await repairAutomations(rest.id);

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'draft',
      description: 'A free starter',
      promoCode: null
    });
    expect(await findAutomation(rest.id, 'referral')).toMatchObject({ status: 'draft' });
  });

  it('restores a welcome whose every offer was retired', async () => {
    const db = await testDb();
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' }
    ]);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, welcome.id));

    await repairAutomations(rest.id);

    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe('A free starter');
  });

  it('leaves the owner’s own wording, and a programme with its reward retired, alone', async () => {
    const db = await testDb();
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'birthday', { status: 'active' }, [{ description: 'Mine' }]);
    const { campaign: programme } = await makeAutomation(rest.id, 'referral');
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, programme.id));

    await repairAutomations(rest.id);

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'active',
      description: 'Mine'
    });
    expect(await automationRow(rest.id, 'referral')).toBeDefined();
    expect(await findAutomation(rest.id, 'referral')).toBeUndefined();
  });
});
