import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { campaign, offerTemplate } from './db/schema';
import {
  addAutomationTemplate,
  automationTemplates,
  ensureBirthdayCampaign,
  ensureWelcomeCampaign,
  findBirthdayCampaign,
  findWelcomeCampaign,
  restoreAutomationTemplate,
  retireAutomationTemplate
} from './offers';

describe('ensureWelcomeCampaign', () => {
  beforeEach(resetDb);

  it('creates the campaign and its template together', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });

    const found = await findWelcomeCampaign(rest.id);
    expect(found?.description).toBe('A free starter');
  });

  it('creates it on both channels, so a new restaurant texts like every other', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });

    expect((await findWelcomeCampaign(rest.id))?.channels).toBe('both');
  });

  it('starts review texts on and reminder texts off', async () => {
    // DB defaults rather than `AUTOMATION_DEFAULTS` keys, so this pins the schema.
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });

    const found = await findWelcomeCampaign(rest.id);
    expect(found?.reminderChannels).toBe('email');
    expect(found?.reviewChannels).toBe('both');
  });

  it('still lets a caller ask for something else', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter', channels: 'email' });

    expect((await findWelcomeCampaign(rest.id))?.channels).toBe('email');
  });

  it('edits the text in place rather than creating a second campaign', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First' });
    await ensureWelcomeCampaign(rest.id, { description: 'Second' });

    const db = await testDb();
    expect(await db.select().from(campaign).where(eq(campaign.restaurantId, rest.id))).toHaveLength(
      1
    );
    expect((await findWelcomeCampaign(rest.id))?.description).toBe('Second');
  });

  it('keeps the promo code when the caller does not mention it', async () => {
    // `promoCode ?? null` would wipe it on every save that omits the field.
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First', promoCode: 'WELCOME10' });
    await ensureWelcomeCampaign(rest.id, { description: 'Second' });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.promoCode).toBe('WELCOME10');
  });

  it('clears the promo code when the caller explicitly passes null', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First', promoCode: 'WELCOME10' });
    await ensureWelcomeCampaign(rest.id, { description: 'First', promoCode: null });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.promoCode).toBeNull();
  });

  it('leaves no orphaned template when it loses the race to create', async () => {
    // The loser applies its text to the survivor and cleans up the template it made.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await ensureWelcomeCampaign(rest.id, { description: 'Applied anyway' });

    const db = await testDb();
    const templates = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(templates).toHaveLength(1);
    expect((await findWelcomeCampaign(rest.id))?.description).toBe('Applied anyway');
  });
});

describe('ensureBirthdayCampaign', () => {
  beforeEach(resetDb);

  it('creates it sending, so provisioning needs no second visit', async () => {
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect(await findBirthdayCampaign(rest.id)).toMatchObject({
      description: 'A free dessert',
      status: 'active'
    });
  });

  it('creates it on both channels, like the welcome offer', async () => {
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect((await findBirthdayCampaign(rest.id))?.channels).toBe('both');
  });

  it('honours a caller that asks for a draft, without touching an existing row', async () => {
    // `statusOnCreate` is a statement about creation alone, or the admin
    // self-heal would switch off an automation an owner turned on.
    const gap = await makeRestaurant();
    await ensureBirthdayCampaign(gap.id, { description: 'Filled in', statusOnCreate: 'draft' });
    expect((await findBirthdayCampaign(gap.id))?.status).toBe('draft');

    const live = await makeRestaurant();
    await ensureBirthdayCampaign(live.id, { description: 'Provisioned' });
    await ensureBirthdayCampaign(live.id, { description: 'Reworded', statusOnCreate: 'draft' });

    expect(await findBirthdayCampaign(live.id)).toMatchObject({
      description: 'Reworded',
      status: 'active'
    });
  });

  it('leaves a switched-off campaign off when its text is edited', async () => {
    // `saveBirthday` goes through here; rewriting status would restart a stopped automation.
    const db = await testDb();
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'First' });
    await db
      .update(campaign)
      .set({ status: 'draft' })
      .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, 'birthday')));

    await ensureBirthdayCampaign(rest.id, { description: 'Second' });

    expect(await findBirthdayCampaign(rest.id)).toMatchObject({
      description: 'Second',
      status: 'draft'
    });
  });

  it('sits alongside the welcome campaign rather than replacing it', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect((await findWelcomeCampaign(rest.id))?.description).toBe('A free starter');
    expect((await findBirthdayCampaign(rest.id))?.description).toBe('A free dessert');
  });
});

describe('an automation’s offer set', () => {
  beforeEach(resetDb);

  /** The active set's descriptions, in the order a guest is shown them. */
  async function setOf(restaurantId: string) {
    const found = await findWelcomeCampaign(restaurantId);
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

    const a = await retireAutomationTemplate(rest.id, welcome.id, starter.id);
    const b = await retireAutomationTemplate(rest.id, welcome.id, dessert.id);

    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: false, reason: 'last' });
    expect(await setOf(rest.id)).toEqual(['A free dessert']);
  });

  it('lets ensureCampaign send again after every offer is somehow retired', async () => {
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
    expect(await findWelcomeCampaign(rest.id)).toBeUndefined();

    await ensureWelcomeCampaign(rest.id, { description: 'A free tiramisù' });

    expect(await setOf(rest.id)).toEqual(['A free tiramisù']);
  });

  it('will not add an offer to another restaurant’s campaign', async () => {
    const mine = await makeRestaurant();
    await makeWelcome(mine.id);
    const theirs = await makeRestaurant();
    const { campaign: theirWelcome } = await makeWelcome(theirs.id, {}, [
      { description: 'Theirs' }
    ]);

    const result = await addAutomationTemplate(mine.id, theirWelcome.id, {
      label: 'Welcome offer',
      description: 'Sneaky insert',
      promoCode: null,
      orderingUrl: null
    });

    expect(result).toEqual({ ok: false, reason: 'missing' });
    expect(await setOf(theirs.id)).toEqual(['Theirs']);
  });

  it('keeps a retired offer’s position clear of the live ones', async () => {
    // Restore puts it past the highest position in the whole set.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);

    await retireAutomationTemplate(rest.id, welcome.id, templates[0].id);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third']);

    await restoreAutomationTemplate(rest.id, welcome.id, templates[0].id);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third', 'First']);

    const positions = (await automationTemplates(welcome.id)).map((t) => t.position);
    expect(new Set(positions).size).toBe(3);
  });
});
