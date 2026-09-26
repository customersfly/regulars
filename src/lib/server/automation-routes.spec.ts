import type { RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { thrownBy } from '../../tests/support/thrown';
import {
  daysFromNow,
  makeAutomation,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeTemplate,
  makeWelcome
} from '../../tests/support/seed';
import { automationActions, automationPageData, automationTypeFrom } from './automation-routes';
import { dashboardStats } from './dashboard-stats';
import { campaign } from './db/schema';
import { AUTOMATION_TYPES, findAutomation, type AutomationType } from './automations';

// The route is wiring; every rule lives in the factory, driven here through
// the `resolve` that names the restaurant.

const REST = {
  id: '',
  name: 'Testaurant',
  slug: 'testaurant',
  logoKey: null,
  accent: null,
  contactEmail: null,
  address: null,
  timezone: 'America/New_York',
  pausedAt: null as Date | null,
  googleReviewUrl: null as string | null,
  redemption: 'online'
};

// `resolve` is a closure because one test needs it to throw, as requireMembership does.
function actionsFor(resolve: () => Promise<typeof REST>, type: AutomationType = 'welcome') {
  return automationActions({ resolve, type: () => type });
}

function eventPosting(fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return {
    request: { formData: async () => form },
    url: new URL('https://customersfly.com/dashboard/testaurant/campaigns')
  } as unknown as RequestEvent;
}

async function save(
  restaurantId: string,
  description: string,
  type: AutomationType = 'welcome',
  fields: Record<string, string> = {}
) {
  // The set's first offer unless a caller names another.
  const found = await findAutomation(restaurantId, type);
  return actionsFor(async () => ({ ...REST, id: restaurantId }), type).saveOffer(
    eventPosting({ description, templateId: found?.templateId ?? '', ...fields })
  );
}

/** One of the offer-set actions, posted with the fields it reads. */
async function offerAction(
  action: 'addOffer' | 'moveOffer' | 'retireOffer' | 'restoreOffer',
  restaurantId: string,
  fields: Record<string, string> = {},
  type: AutomationType = 'welcome'
) {
  return actionsFor(async () => ({ ...REST, id: restaurantId }), type)[action](
    eventPosting(fields)
  );
}

/** A birthday campaign the owner has switched off: a draft, email only. */
async function makeBirthday(restaurantId: string, over: Record<string, unknown> = {}) {
  const { template } = await makeAutomation(
    restaurantId,
    'birthday',
    { name: 'Birthday offer', status: 'draft', ...over },
    [{ name: 'Birthday offer' }]
  );
  return template;
}

async function channelsFor(restaurantId: string, type: AutomationType) {
  const db = await testDb();
  const [row] = await db
    .select({
      channels: campaign.channels,
      reminder: campaign.reminderChannels,
      review: campaign.reviewChannels,
      status: campaign.status
    })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)));
  return row;
}

describe('which automation the URL names', () => {
  it('accepts every automation there is', () => {
    for (const type of AUTOMATION_TYPES) expect(automationTypeFrom(type)).toBe(type);
  });

  it('404s on anything else rather than matching no row', async () => {
    expect((await thrownBy(() => automationTypeFrom('broadcast')))?.status).toBe(404);
    expect((await thrownBy(() => automationTypeFrom(undefined)))?.status).toBe(404);
  });
});

describe('editing an automation offer', () => {
  beforeEach(resetDb);

  it('stores the offer’s own link, and an emptied box clears it', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await save(rest.id, 'A free tiramisù', 'welcome', {
      orderingUrl: 'https://order.example/items/tiramisu'
    });
    expect((await findAutomation(rest.id, 'welcome'))?.orderingUrl).toBe(
      'https://order.example/items/tiramisu'
    );

    const refused = (await save(rest.id, 'A free tiramisù', 'welcome', {
      orderingUrl: 'not a link'
    })) as { status: number; data: { message: string } };
    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('full http(s) address');

    // An emptied box means "back to the ordering page".
    await save(rest.id, 'A free tiramisù', 'welcome', { orderingUrl: '' });
    expect((await findAutomation(rest.id, 'welcome'))?.orderingUrl).toBeNull();
  });

  it('leaves the link alone when the form never carried the field', async () => {
    // A counter restaurant's page renders no Link field; absence is not "clear it".
    const rest = await makeRestaurant({ redemption: 'in-store' });
    await makeWelcome(rest.id);
    await save(rest.id, 'A free tiramisù', 'welcome', {
      orderingUrl: 'https://order.example/items/tiramisu'
    });

    await save(rest.id, 'A free tiramisù, reworded');

    expect((await findAutomation(rest.id, 'welcome'))?.orderingUrl).toBe(
      'https://order.example/items/tiramisu'
    );
  });

  it('rewrites the text future guests will receive', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await save(rest.id, 'A free tiramisù on your next visit');

    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe(
      'A free tiramisù on your next visit'
    );
  });

  it('refuses an empty offer and changes nothing', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    const result = await save(rest.id, '   ');

    expect(result).toMatchObject({
      status: 400,
      data: { message: 'Please describe the welcome offer.' }
    });
    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe(template.description);
  });

  it('does not switch a draft on by saving its wording', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    await save(rest.id, 'A free dessert to celebrate your birthday', 'birthday');

    expect((await channelsFor(rest.id, 'birthday')).status).toBe('draft');
  });

  it('writes nothing when the restaurant cannot be resolved', async () => {
    // A non-member's POST: `requireMembership` throws before the action body.
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);
    const actions = actionsFor(async () => {
      throw new Error('not yours');
    });

    await expect(
      actions.saveOffer(eventPosting({ description: 'Sneaky rewrite', templateId: template.id }))
    ).rejects.toThrow('not yours');
    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe(template.description);
  });
});

describe('switching an automation on and off', () => {
  beforeEach(resetDb);

  it('turns the birthday offer on and off again', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }), 'birthday');

    expect(await actions.toggle(eventPosting({}))).toEqual({ active: true });
    expect((await channelsFor(rest.id, 'birthday')).status).toBe('active');

    expect(await actions.toggle(eventPosting({}))).toEqual({ active: false });
    expect((await channelsFor(rest.id, 'birthday')).status).toBe('draft');
  });

  it('refuses to switch the welcome offer off', async () => {
    // The page renders no control for this; a crafted post gets the same answer.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    expect(await actions.toggle(eventPosting({}))).toMatchObject({ status: 400 });
    expect((await channelsFor(rest.id, 'welcome')).status).toBe('active');
  });

  it('says so rather than conjuring a campaign that was never provisioned', async () => {
    const rest = await makeRestaurant();
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }), 'birthday');

    expect(await actions.toggle(eventPosting({}))).toMatchObject({ status: 404 });
  });
});

describe('an automation’s offer set', () => {
  beforeEach(resetDb);

  /** The welcome set as the owner's page reads it: active, in order. */
  async function setOf(restaurantId: string) {
    const found = await findAutomation(restaurantId, 'welcome');
    return (found?.offers ?? []).map((o) => o.description);
  }

  it('adds an offer to the end, and issues every one of them', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'A free starter' }]);

    expect(await offerAction('addOffer', rest.id, { description: 'A free dessert' })).toMatchObject(
      {
        added: true
      }
    );

    expect(await setOf(rest.id)).toEqual(['A free starter', 'A free dessert']);
    // The first offer stays the one the admin form edits.
    expect((await findAutomation(rest.id, 'welcome'))?.description).toBe('A free starter');
  });

  it('stops at the cap, and retiring one makes room', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'Offer 1' }]);
    for (const description of ['Offer 2', 'Offer 3', 'Offer 4', 'Offer 5']) {
      expect(await offerAction('addOffer', rest.id, { description })).toMatchObject({
        added: true
      });
    }

    const refused = (await offerAction('addOffer', rest.id, { description: 'Offer 6' })) as {
      status: number;
      data: { message: string };
    };
    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('up to 5');

    const { offers } = (await findAutomation(rest.id, 'welcome'))!;
    await offerAction('retireOffer', rest.id, { templateId: offers[4].id });
    expect(await offerAction('addOffer', rest.id, { description: 'Offer 6' })).toMatchObject({
      added: true
    });
  });

  it('refuses to add a second birthday present', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    const refused = (await offerAction(
      'addOffer',
      rest.id,
      { description: 'A second dessert' },
      'birthday'
    )) as { status: number; data: { message: string } };

    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('one offer');
  });

  it('moves an offer up and down, and does nothing at the ends', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);
    const { offers } = (await findAutomation(rest.id, 'welcome'))!;

    await offerAction('moveOffer', rest.id, { templateId: offers[2].id, direction: 'up' });
    expect(await setOf(rest.id)).toEqual(['First', 'Third', 'Second']);

    await offerAction('moveOffer', rest.id, { templateId: offers[2].id, direction: 'down' });
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);

    // Already at the top: a success that writes nothing.
    expect(
      await offerAction('moveOffer', rest.id, { templateId: offers[0].id, direction: 'up' })
    ).toMatchObject({ moved: true });
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);
  });

  it('refuses a direction it does not recognise', async () => {
    const rest = await makeRestaurant();
    const { templates } = await makeWelcome(rest.id);

    const refused = (await offerAction('moveOffer', rest.id, {
      templateId: templates[0].id,
      direction: 'sideways'
    })) as { status: number };

    expect(refused.status).toBe(400);
  });

  it('retires an offer, keeps its gifts, and puts it back on request', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const { offers } = (await findAutomation(rest.id, 'welcome'))!;

    expect(await offerAction('retireOffer', rest.id, { templateId: offers[1].id })).toMatchObject({
      retired: true
    });
    expect(await setOf(rest.id)).toEqual(['A free starter']);

    expect(await offerAction('restoreOffer', rest.id, { templateId: offers[1].id })).toMatchObject({
      restored: true
    });
    expect(await setOf(rest.id)).toEqual(['A free starter', 'A free dessert']);
  });

  it('refuses to retire the last offer, which would leave nothing to send', async () => {
    // An automation with no active offer reads as absent and 500s the signup page.
    const rest = await makeRestaurant();
    const { templates } = await makeWelcome(rest.id);

    const refused = (await offerAction('retireOffer', rest.id, {
      templateId: templates[0].id
    })) as { status: number; data: { message: string } };

    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('at least one');
    expect(await setOf(rest.id)).toHaveLength(1);
  });

  it('refuses to restore a birthday offer, like it refuses to add one', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeAutomation(rest.id, 'birthday', { status: 'active' }, [
      { name: 'Birthday offer' }
    ]);

    const refused = (await offerAction(
      'restoreOffer',
      rest.id,
      { templateId: template.id },
      'birthday'
    )) as { status: number; data: { message: string } };

    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('one offer');
  });

  it('matches nothing for an offer belonging to another restaurant', async () => {
    const mine = await makeRestaurant();
    await makeWelcome(mine.id);
    const theirs = await makeRestaurant();
    const { templates } = await makeWelcome(theirs.id, {}, [{ description: 'Theirs' }]);

    const refused = (await actionsFor(async () => ({ ...REST, id: mine.id })).saveOffer(
      eventPosting({ description: 'Sneaky rewrite', templateId: templates[0].id })
    )) as { status: number };

    expect(refused.status).toBe(404);
    expect(await setOf(theirs.id)).toEqual(['Theirs']);
  });
});

describe('the automation text switches', () => {
  beforeEach(resetDb);

  it('turns the welcome text off and on again', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'both' });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    expect(await actions.toggleText(eventPosting({}))).toEqual({ texts: false });
    expect((await channelsFor(rest.id, 'welcome')).channels).toBe('email');

    expect(await actions.toggleText(eventPosting({}))).toEqual({ texts: true });
    expect((await channelsFor(rest.id, 'welcome')).channels).toBe('both');
  });

  it('keeps each stage’s texts on its own switch', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'email',
      reviewChannels: 'email'
    });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    await actions.toggleReminderText(eventPosting({}));

    const after = await channelsFor(rest.id, 'welcome');
    expect(after.reminder).toBe('both');
    expect(after.channels).toBe('both');
    expect(after.review).toBe('email');

    await actions.toggleReviewText(eventPosting({}));
    expect((await channelsFor(rest.id, 'welcome')).review).toBe('both');
  });

  it('switches the birthday reminder texts, which that page now owns', async () => {
    // Writes the birthday row's own column, not the welcome one's.
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }), 'birthday');

    expect(await actions.toggleReminderText(eventPosting({}))).toEqual({ reminderTexts: true });
    expect((await channelsFor(rest.id, 'birthday')).reminder).toBe('both');
  });

  it('refuses the review switch on an automation that sends no review request', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }), 'birthday');

    expect(await actions.toggleReviewText(eventPosting({}))).toMatchObject({ status: 400 });
    expect((await channelsFor(rest.id, 'birthday')).review).toBe('both');
  });

  it('switches the birthday text without touching the automation’s own on/off', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }), 'birthday');

    expect(await actions.toggleText(eventPosting({}))).toEqual({ texts: true });

    const row = await channelsFor(rest.id, 'birthday');
    expect(row.channels).toBe('both');
    expect(row.status).toBe('draft');
  });

  it('says so rather than conjuring a campaign that was never provisioned', async () => {
    const rest = await makeRestaurant();
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    expect(await actions.toggleText(eventPosting({}))).toMatchObject({ status: 404 });
  });

  it('fails loudly on a text-only campaign rather than reporting a change', async () => {
    // A refusal the UI cannot tell from a success toasts "switched off" over a
    // campaign still texting.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'sms' });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    const result = await actions.toggleText(eventPosting({}));

    expect(result).toMatchObject({ status: 409 });
    expect((result as { data: { message: string } }).data.message).toMatch(/text only/i);
    expect((await channelsFor(rest.id, 'welcome')).channels).toBe('sms');
  });
});

describe('what an automation page is given', () => {
  beforeEach(resetDb);

  const ORIGIN = 'https://customersfly.com';

  /** A second, unpaused restaurant with a welcome offer, for the pause test. */
  async function open() {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    return rest;
  }

  it('404s for an automation the restaurant was never provisioned with', async () => {
    const rest = await makeRestaurant();

    await expect(automationPageData(rest, 'birthday', ORIGIN)).rejects.toMatchObject({
      status: 404
    });
  });

  it('reports the same click figures the dashboard tile does', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (const clicked of [true, true, false]) {
      const cust = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        clicked ? { clickedAt: new Date() } : {}
      );
    }

    const data = await automationPageData(rest, 'welcome', ORIGIN);
    const dashboard = await dashboardStats(rest);

    expect(data.stats.issued).toBe(3);
    expect(data.stats.clicked).toBe(2);
    expect(data.stats.rate).toBe(2 / 3);
    expect(data.stats.issued).toBe(dashboard.issued);
    expect(data.stats.clicked).toBe(dashboard.clicked);
    expect(data.stats.rate).toBe(dashboard.rate);
  });

  it('renders every stage of the welcome sequence', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'both',
      reviewChannels: 'both'
    });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.preview.stages.map((s) => s.label)).toEqual([
      'Welcome offer',
      'Reminder',
      'Review request'
    ]);
    // Every stage comes out of the send's own template functions.
    for (const stage of data.preview!.stages) {
      expect(stage.email.subject).toBeTruthy();
      expect(stage.email.html).toContain('<!doctype html>');
      expect(stage.sms?.body).toBeTruthy();
    }
  });

  it('shows no text for a stage whose own channel is off, and only that stage', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'email',
      reviewChannels: 'both'
    });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    const [welcome, reminder, review] = data.preview!.stages;
    expect(welcome.sms).not.toBeNull();
    expect(reminder.sms).toBeNull();
    expect(review.sms).not.toBeNull();
  });

  it('gives the birthday page its offer and its reminder, and no review request', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id, { channels: 'both' });

    const data = await automationPageData(rest, 'birthday', ORIGIN);

    expect(data.preview.stages.map((s) => s.label)).toEqual(['Birthday offer', 'Reminder']);
    expect(data.copy.hasReminder).toBe(true);
    expect(data.copy.hasReview).toBe(false);
    expect(data.copy.canSwitchOff).toBe(true);
  });

  it('previews the birthday reminder text from the birthday row’s own column', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id, { channels: 'email', reminderChannels: 'both' });

    const data = await automationPageData(rest, 'birthday', ORIGIN);

    const [own, reminder] = data.preview!.stages;
    expect(own.sms).toBeNull();
    expect(reminder.sms).not.toBeNull();
  });

  it('marks the review request unsendable without a Google review link', async () => {
    const rest = await makeRestaurant({ googleReviewUrl: null });
    await makeWelcome(rest.id);

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    const review = data.preview!.stages.find((s) => s.label === 'Review request')!;
    expect(review.blocked).toMatch(/Google review link/i);
    expect(data.preview!.stages.filter((s) => s.blocked !== null)).toHaveLength(1);
  });

  it('leaves the review request unmarked once there is somewhere to send', async () => {
    const rest = await makeRestaurant({ googleReviewUrl: 'https://g.page/r/xyz' });
    await makeWelcome(rest.id);

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.preview!.stages.every((s) => s.blocked === null)).toBe(true);
  });

  it('reports a paused restaurant as paused', async () => {
    const rest = await makeRestaurant({ pausedAt: new Date() });
    await makeWelcome(rest.id);

    expect((await automationPageData(rest, 'welcome', ORIGIN)).paused).toBe(true);
    expect((await automationPageData(await open(), 'welcome', ORIGIN)).paused).toBe(false);
  });

  it('describes who a text switch reaches, without claiming the whole list', async () => {
    // The welcome text goes out at signup, so it reaches nobody already on the list.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeCustomer(rest.id, { smsConsentAt: new Date() });

    const welcome = await automationPageData(rest, 'welcome', ORIGIN);
    expect(welcome.smsAudience).toMatch(/not texted by this/i);
    expect(welcome.smsAudience).toMatch(/joined in the last 30 days/i);

    await makeBirthday(rest.id);
    await makeCustomer(rest.id, { smsConsentAt: new Date(), birthdayMonth: 5, birthdayDay: 1 });
    const birthday = await automationPageData(rest, 'birthday', ORIGIN);
    expect(birthday.smsAudience).toMatch(/^1 guest has a birthday on file/i);
    expect(birthday.smsAudience).toMatch(/one text a year/i);
  });

  it('warns that the reminder switch texts guests already in the window', async () => {
    // Flipping `reminderChannels` owes every guest already in the window a
    // text on the next hourly pass; the welcome switch's copy says the opposite.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    // Five days ago: inside the four-to-seven-day reminder window, unredeemed.
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-5) }
    );

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.reminderAudience).toMatch(/already inside the reminder window/i);
    expect(data.reminderAudience).toMatch(/\b1 guest is\b/);
    expect(data.reminderAudience).not.toMatch(/not texted by this/i);
    expect(data.smsAudience).toMatch(/not texted by this/i);
    // That guest has not engaged, so the review switch reaches nobody yet.
    expect(data.reviewAudience).toMatch(/Nobody is currently owed a review text/i);
  });

  it('counts a guest whose click is in the review window against that switch alone', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-6), clickedAt: daysFromNow(-1.5) }
    );

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.reviewAudience).toMatch(/used their gift/i);
    expect(data.reviewAudience).toMatch(/\b1 guest has\b/);
    // A clicked offer is out of the reminder window by definition.
    expect(data.reminderAudience).toMatch(/Nobody is currently inside the reminder window/i);
  });

  it('counts an in-store redemption in the review window the same way', async () => {
    const rest = await makeRestaurant({ redemption: 'both' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-6), redeemedAt: daysFromNow(-1.5) }
    );

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.reviewAudience).toMatch(/\b1 guest has\b/);
    expect(data.reminderAudience).toMatch(/Nobody is currently inside the reminder window/i);
  });

  it('tells the truth about the review switch when there is no review link', async () => {
    // This guest's click is inside the window and would otherwise be counted.
    const rest = await makeRestaurant({ googleReviewUrl: null });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-6), clickedAt: daysFromNow(-1.5) }
    );

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.reviewAudience).toMatch(/no Google review link/i);
    expect(data.reviewAudience).not.toMatch(/would be texted on the next hourly run/i);
  });

  it('says nothing goes out immediately when the windows are empty', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    // Issued today: not yet due a reminder.
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.reminderAudience).toMatch(/Nobody is currently inside/i);
    expect(data.reviewAudience).toMatch(/Nobody is currently owed/i);
  });

  it('hands the page the channel columns, not does-it-text booleans', async () => {
    // A boolean collapses 'sms' into "texts: true" and the page draws email as on.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'sms',
      reminderChannels: 'email',
      reviewChannels: 'both'
    });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.channels).toBe('sms');
    expect(data.reminderChannels).toBe('email');
    expect(data.reviewChannels).toBe('both');
  });

  it('describes the email audience in the campaign’s own terms', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeBirthday(rest.id);

    const welcome = await automationPageData(rest, 'welcome', ORIGIN);
    const birthday = await automationPageData(rest, 'birthday', ORIGIN);

    expect(welcome.copy.emailAudience).toMatch(/joins your VIP list/i);
    expect(birthday.copy.emailAudience).toMatch(/gave you their birthday/i);
    expect(birthday.copy.emailAudience).not.toMatch(/every guest/i);
  });

  it('gives the birthday page a reminder audience and no review audience', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    const data = await automationPageData(rest, 'birthday', ORIGIN);
    expect(data.reminderAudience).toMatch(/reminder window/i);
    expect(data.reviewAudience).toBeNull();
  });

  it('counts a text preview against a real offer link, not a placeholder', async () => {
    // A short placeholder leaves room the real send has to clamp.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'both' });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    const body = data.preview!.stages[0].sms!.body;
    expect(body).not.toContain('/go/sample');
    expect(body).toMatch(/\/go\/[A-Za-z0-9_-]{8,}/);
  });
});

describe('the referral programme’s page', () => {
  beforeEach(resetDb);

  async function programme() {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'referral', { rewardCap: 5 }, [
      { name: 'Refer a friend', description: '$5 off $15' }
    ]);
    return rest;
  }

  const saveCap = (restaurantId: string, cap: string, type: AutomationType = 'referral') =>
    actionsFor(async () => ({ ...REST, id: restaurantId }), type).saveCap(eventPosting({ cap }));

  it('resolves like every other automation and carries its limit and funnel', async () => {
    const rest = await programme();
    expect(automationTypeFrom('referral')).toBe('referral');

    const data = await automationPageData(rest, 'referral', 'https://customersfly.com');

    expect(data.copy).toMatchObject({ canSwitchOff: true, hasReview: false, hasReminder: true });
    expect(data.plural).toBe(false);
    expect(data.referral).toEqual({
      cap: 5,
      capMax: 50,
      stats: { invited: 0, joined: 0, qualified: 0 }
    });
    expect(data.preview.stages.map((s) => s.label)).toEqual([
      'Referral invite',
      'Referral reward',
      'Reminder'
    ]);
  });

  it('leaves the other automations’ pages without one', async () => {
    const rest = await programme();
    const data = await automationPageData(rest, 'welcome', 'https://customersfly.com');
    expect(data.referral).toBeNull();
  });

  it('saves a reward limit, through the resolve that names the restaurant', async () => {
    const rest = await programme();

    expect(await saveCap(rest.id, '8')).toEqual({ capSaved: true });
    expect((await findAutomation(rest.id, 'referral'))?.rewardCap).toBe(8);

    await expect(
      actionsFor(async () => {
        throw new Error('not a member');
      }, 'referral').saveCap(eventPosting({ cap: '9' }))
    ).rejects.toThrow('not a member');
    expect((await findAutomation(rest.id, 'referral'))?.rewardCap).toBe(8);
  });

  it('refuses a limit that is not a whole number from 1 to 50', async () => {
    const rest = await programme();
    for (const bad of ['0', '51', '2.5', '', 'lots']) {
      expect(await saveCap(rest.id, bad)).toMatchObject({ status: 400 });
    }
    expect((await findAutomation(rest.id, 'referral'))?.rewardCap).toBe(5);
  });

  it('has no reward limit on any other automation, and sends one offer', async () => {
    const rest = await programme();
    expect(await saveCap(rest.id, '8', 'welcome')).toMatchObject({ status: 400 });
    expect(
      await offerAction('addOffer', rest.id, { description: 'A second reward' }, 'referral')
    ).toMatchObject({ status: 400 });
  });

  it('can be switched off and on again', async () => {
    const rest = await programme();
    const toggle = () =>
      actionsFor(async () => ({ ...REST, id: rest.id }), 'referral').toggle(eventPosting({}));

    expect(await toggle()).toEqual({ active: false });
    expect(await toggle()).toEqual({ active: true });
  });
});
