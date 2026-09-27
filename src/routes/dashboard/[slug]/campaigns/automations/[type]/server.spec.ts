import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { campaign } from '$lib/server/db/schema';
import { dashboardStats } from '$lib/server/dashboard-stats';
import { findAutomation, type AutomationType } from '$lib/server/automations';
import { resetDb, testDb } from '../../../../../../tests/support/db';
import { routeEvent } from '../../../../../../tests/support/requests';
import { thrownBy } from '../../../../../../tests/support/thrown';
import {
  daysFromNow,
  makeAutomation,
  makeCustomer,
  makeMember,
  makeOffer,
  makeReferral,
  makeRestaurant,
  makeUser,
  makeWelcome
} from '../../../../../../tests/support/seed';
import { actions, load } from './+page.server';

const ROUTE = '/dashboard/[slug]/campaigns/automations/[type]';

type Rest = Awaited<ReturnType<typeof makeRestaurant>>;
type ActionEvent = Parameters<(typeof actions)['toggle']>[0];

let admin: Awaited<ReturnType<typeof makeUser>>;

beforeEach(async () => {
  await resetDb();
  admin = await makeUser({ role: 'admin' });
});

async function eventFor(rest: Rest, type: string, fields?: Record<string, string>, user = admin) {
  return routeEvent(ROUTE, { user, params: { slug: rest.slug, type }, fields });
}

const pageOf = async (rest: Rest, type: AutomationType = 'welcome') =>
  load((await eventFor(rest, type)) as unknown as Parameters<typeof load>[0]);

async function post(
  action: keyof typeof actions,
  rest: Rest,
  fields: Record<string, string> = {},
  type: AutomationType = 'welcome'
) {
  const event = (await eventFor(rest, type, fields)) as unknown as ActionEvent;
  return actions[action](event);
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

async function rowOf(restaurantId: string, type: AutomationType) {
  const db = await testDb();
  const [row] = await db
    .select()
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)));
  return row;
}

/** The welcome set as a guest is shown it. */
async function setOf(restaurantId: string, type: AutomationType = 'welcome') {
  return ((await findAutomation(restaurantId, type))?.offers ?? []).map((o) => o.description);
}

const firstOffer = async (restaurantId: string, type: AutomationType = 'welcome') =>
  (await findAutomation(restaurantId, type))!.offers[0];

describe('who reaches an automation page', () => {
  it('404s on a type that is not an automation, and on one never provisioned', async () => {
    const rest = await makeRestaurant();
    expect((await thrownBy(async () => pageOf(rest, 'broadcast' as AutomationType)))?.status).toBe(
      404
    );
    expect((await thrownBy(async () => pageOf(rest, 'birthday')))?.status).toBe(404);
  });

  it('refuses an owner of another restaurant before any action runs', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const outsider = await makeUser();
    await makeMember(outsider.id, (await makeRestaurant()).id);

    const refused = await thrownBy(() =>
      eventFor(rest, 'welcome', { description: 'Sneaky rewrite' }, outsider)
    );

    expect(refused?.status).toBe(404);
  });
});

describe('editing an automation offer', () => {
  it('rewrites the text future guests get, and its own link', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const { id } = await firstOffer(rest.id);

    expect(
      await post('saveOffer', rest, {
        templateId: id,
        description: 'A free tiramisù',
        orderingUrl: 'https://order.example/items/tiramisu'
      })
    ).toEqual({ ok: true });
    expect(await firstOffer(rest.id)).toMatchObject({
      description: 'A free tiramisù',
      orderingUrl: 'https://order.example/items/tiramisu'
    });

    const refused = await post('saveOffer', rest, {
      templateId: id,
      description: 'A free tiramisù',
      orderingUrl: 'not a link'
    });
    expect(refused).toMatchObject({ status: 400, data: { message: /full http\(s\) address/ } });

    // An emptied box means "back to the ordering page".
    await post('saveOffer', rest, {
      templateId: id,
      description: 'A free tiramisù',
      orderingUrl: ''
    });
    expect((await firstOffer(rest.id)).orderingUrl).toBeNull();
  });

  it('leaves the link alone when the form never carried the field', async () => {
    // An in-store restaurant's form has no Link field; absence is not "clear it".
    const rest = await makeRestaurant({ redemption: 'in-store' });
    await makeWelcome(rest.id, {}, [{ orderingUrl: 'https://order.example/items/tiramisu' }]);
    const { id } = await firstOffer(rest.id);

    await post('saveOffer', rest, { templateId: id, description: 'Reworded' });

    expect((await firstOffer(rest.id)).orderingUrl).toBe('https://order.example/items/tiramisu');
  });

  it('refuses an empty offer and changes nothing', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    expect(
      await post('saveOffer', rest, { templateId: template.id, description: '   ' })
    ).toMatchObject({ status: 400, data: { message: 'Please describe the offer.' } });
    expect((await firstOffer(rest.id)).description).toBe(template.description);
  });

  it('does not switch a draft on by saving its wording', async () => {
    const rest = await makeRestaurant();
    const template = await makeBirthday(rest.id);

    await post(
      'saveOffer',
      rest,
      { templateId: template.id, description: 'A free dessert' },
      'birthday'
    );

    expect((await rowOf(rest.id, 'birthday')).status).toBe('draft');
  });

  it('matches nothing for an offer belonging to another restaurant', async () => {
    const mine = await makeRestaurant();
    await makeWelcome(mine.id);
    const theirs = await makeRestaurant();
    const { template } = await makeWelcome(theirs.id, {}, [{ description: 'Theirs' }]);

    expect(
      await post('saveOffer', mine, { templateId: template.id, description: 'Sneaky' })
    ).toMatchObject({ status: 404 });
    expect(await post('retireOffer', mine, { templateId: template.id })).toMatchObject({
      status: 404
    });
    expect(await setOf(theirs.id)).toEqual(['Theirs']);
  });
});

describe('an automation’s offer set', () => {
  it('adds offers to the end, up to five, and retiring one makes room', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'Offer 1' }]);
    for (const description of ['Offer 2', 'Offer 3', 'Offer 4', 'Offer 5']) {
      expect(await post('addOffer', rest, { description })).toEqual({ ok: true });
    }
    expect(await setOf(rest.id)).toEqual(['Offer 1', 'Offer 2', 'Offer 3', 'Offer 4', 'Offer 5']);

    expect(await post('addOffer', rest, { description: 'Offer 6' })).toMatchObject({
      status: 400,
      data: { message: /up to 5/ }
    });

    const { offers } = (await findAutomation(rest.id, 'welcome'))!;
    await post('retireOffer', rest, { templateId: offers[4].id });
    expect(await post('addOffer', rest, { description: 'Offer 6' })).toEqual({ ok: true });
  });

  it('holds the birthday and the referral reward to one offer, added or restored', async () => {
    const rest = await makeRestaurant();
    const birthday = await makeBirthday(rest.id);
    await makeReferral(rest.id);

    for (const type of ['birthday', 'referral'] as const) {
      expect(await post('addOffer', rest, { description: 'A second' }, type)).toMatchObject({
        status: 400,
        data: { message: 'This automation sends one offer.' }
      });
    }
    expect(await post('restoreOffer', rest, { templateId: birthday.id }, 'birthday')).toMatchObject(
      { status: 400, data: { message: /one offer/ } }
    );
  });

  it('moves an offer up and down, and does nothing at the ends', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);
    const { offers } = (await findAutomation(rest.id, 'welcome'))!;

    await post('moveOffer', rest, { templateId: offers[2].id, direction: 'up' });
    expect(await setOf(rest.id)).toEqual(['First', 'Third', 'Second']);

    await post('moveOffer', rest, { templateId: offers[2].id, direction: 'down' });
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);

    expect(await post('moveOffer', rest, { templateId: offers[0].id, direction: 'up' })).toEqual({
      ok: true
    });
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);

    expect(
      await post('moveOffer', rest, { templateId: offers[0].id, direction: 'sideways' })
    ).toMatchObject({ status: 400 });
  });

  it('retires an offer, keeps it listed as retired, and puts it back at the end', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);
    const { offers } = (await findAutomation(rest.id, 'welcome'))!;

    expect(await post('retireOffer', rest, { templateId: offers[0].id })).toEqual({ ok: true });
    expect(await setOf(rest.id)).toEqual(['Second', 'Third']);
    expect((await pageOf(rest)).retired.map((o) => o.description)).toEqual(['First']);

    expect(await post('restoreOffer', rest, { templateId: offers[0].id })).toEqual({ ok: true });
    expect(await setOf(rest.id)).toEqual(['Second', 'Third', 'First']);
  });

  it('refuses to retire the last offer, which would leave nothing to send', async () => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    expect(await post('retireOffer', rest, { templateId: template.id })).toMatchObject({
      status: 400,
      data: { message: /at least one/ }
    });
    expect(await setOf(rest.id)).toHaveLength(1);
  });
});

describe('switching an automation on and off', () => {
  it('turns the birthday offer on and off again, from the stored state', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    expect(await post('toggle', rest, {}, 'birthday')).toEqual({ active: true });
    expect((await rowOf(rest.id, 'birthday')).status).toBe('active');
    expect(await post('toggle', rest, {}, 'birthday')).toEqual({ active: false });
    expect((await rowOf(rest.id, 'birthday')).status).toBe('draft');
  });

  it('refuses to switch the welcome offer off', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect(await post('toggle', rest)).toMatchObject({ status: 400 });
    expect((await rowOf(rest.id, 'welcome')).status).toBe('active');
  });

  it('says so rather than conjuring a campaign that was never provisioned', async () => {
    const rest = await makeRestaurant();
    expect(await post('toggle', rest, {}, 'birthday')).toMatchObject({ status: 404 });
    expect(await post('toggleText', rest)).toMatchObject({ status: 404 });
  });
});

describe('the text switches', () => {
  it('turns the welcome text off and on again', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'both' });

    expect(await post('toggleText', rest)).toEqual({ texts: false });
    expect((await rowOf(rest.id, 'welcome')).channels).toBe('email');
    expect(await post('toggleText', rest)).toEqual({ texts: true });
    expect((await rowOf(rest.id, 'welcome')).channels).toBe('both');
  });

  it('keeps each stage’s texts on its own switch', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'email',
      reviewChannels: 'email'
    });

    await post('toggleReminderText', rest);
    expect(await rowOf(rest.id, 'welcome')).toMatchObject({
      channels: 'both',
      reminderChannels: 'both',
      reviewChannels: 'email'
    });

    await post('toggleReviewText', rest);
    expect((await rowOf(rest.id, 'welcome')).reviewChannels).toBe('both');
  });

  it('switches the birthday’s own and reminder texts, never its on/off', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    expect(await post('toggleText', rest, {}, 'birthday')).toEqual({ texts: true });
    expect(await post('toggleReminderText', rest, {}, 'birthday')).toEqual({ texts: true });
    expect(await rowOf(rest.id, 'birthday')).toMatchObject({
      channels: 'both',
      reminderChannels: 'both',
      status: 'draft'
    });
  });

  it('refuses the review switch on an automation that sends no review request', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    expect(await post('toggleReviewText', rest, {}, 'birthday')).toMatchObject({ status: 400 });
    expect((await rowOf(rest.id, 'birthday')).reviewChannels).toBe('both');
  });

  it('fails loudly on a text-only campaign rather than reporting a change', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'sms' });

    expect(await post('toggleText', rest)).toMatchObject({
      status: 409,
      data: { message: /text only/i }
    });
    expect((await rowOf(rest.id, 'welcome')).channels).toBe('sms');
  });
});

describe('what an automation page shows', () => {
  it('reports the same click figures the dashboard tile does', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (const clicked of [true, true, false]) {
      const guest = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
        clicked ? { clickedAt: new Date() } : {}
      );
    }

    const { stats } = await pageOf(rest);
    const dashboard = await dashboardStats(rest);

    expect(stats).toMatchObject({ issued: 3, clicked: 2, rate: 2 / 3 });
    expect(stats).toMatchObject({
      issued: dashboard.issued,
      clicked: dashboard.clicked,
      rate: dashboard.rate
    });
  });

  it('hands over the channel columns, not does-it-text booleans', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'sms',
      reminderChannels: 'email',
      reviewChannels: 'both'
    });

    expect(await pageOf(rest)).toMatchObject({
      channels: 'sms',
      reminderChannels: 'email',
      reviewChannels: 'both'
    });
  });

  it('renders every stage of the welcome, each through the send’s own templates', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'email',
      reviewChannels: 'both'
    });

    const { stages } = await pageOf(rest);

    expect(stages.map((s) => s.label)).toEqual(['Welcome offer', 'Reminder', 'Review request']);
    for (const stage of stages) expect(stage.email.html).toContain('<!doctype html>');
    // Each stage's text follows its own column.
    expect(stages.map((s) => s.sms !== null)).toEqual([true, false, true]);
    // Measured against a real-length link, not a short placeholder.
    expect(stages[0].sms!.body).toMatch(/\/go\/[A-Za-z0-9_-]{8,}/);
  });

  it('gives the birthday its offer and its reminder, from its own row', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id, { channels: 'email', reminderChannels: 'both' });

    const data = await pageOf(rest, 'birthday');

    expect(data.stages.map((s) => [s.label, s.sms !== null])).toEqual([
      ['Birthday offer', false],
      ['Reminder', true]
    ]);
    expect(data).toMatchObject({ canSwitchOff: true, reviewChannels: null });
    expect(data.audience.review).toBeNull();
  });

  it('marks the review request unsendable without a Google review link', async () => {
    const rest = await makeRestaurant({ googleReviewUrl: null });
    await makeWelcome(rest.id);

    const { stages } = await pageOf(rest);

    expect(stages.filter((s) => s.blocked !== null).map((s) => s.label)).toEqual([
      'Review request'
    ]);
    expect(stages.at(-1)!.blocked).toMatch(/Google review link/);
  });
});

// Each switch's confirmation names who it would text on the next pass: counted
// by `countOwedTexts`, the stage records the hourly job selects by.
describe('who a text switch would reach', () => {
  it('says the welcome text reaches new signups, and the birthday its pool', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeBirthday(rest.id);
    await makeCustomer(rest.id, { smsConsentAt: new Date(), birthdayMonth: 5, birthdayDay: 1 });

    const welcome = await pageOf(rest);
    expect(welcome.audience.own).toMatch(/not texted by this/i);
    expect(welcome.audience.own).toMatch(/1 joined in the last 30 days/i);

    const birthday = await pageOf(rest, 'birthday');
    expect(birthday.audience.own).toMatch(/^1 guest has a birthday on file/);
  });

  it('counts a guest inside the reminder window against that switch alone', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    // Five days old and unused: inside the four-to-seven-day window.
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-5) }
    );

    const { audience } = await pageOf(rest);

    expect(audience.reminder).toMatch(/\b1 guest is already inside the reminder window/);
    expect(audience.review).toMatch(/Nobody is currently owed a review text/);
  });

  it('counts a click or a redemption in the review window against the review switch', async () => {
    const rest = await makeRestaurant({ redemption: 'both' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (const used of [{ clickedAt: daysFromNow(-1.5) }, { redeemedAt: daysFromNow(-1.5) }]) {
      const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
        { issuedAt: daysFromNow(-6), ...used }
      );
    }

    const { audience } = await pageOf(rest);

    expect(audience.review).toMatch(/\b2 guests have used their gift/);
    expect(audience.reminder).toMatch(/Nobody is currently inside the reminder window/);
  });

  it('tells the truth about the review switch when there is no review link', async () => {
    const rest = await makeRestaurant({ googleReviewUrl: null });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-6), clickedAt: daysFromNow(-1.5) }
    );

    const { audience } = await pageOf(rest);

    expect(audience.review).toMatch(/no Google review link/);
    expect(audience.review).not.toMatch(/next hourly run/);
  });

  it('says a switched-off referral programme texts nobody', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeReferral(rest.id, { status: 'draft' });

    expect((await pageOf(rest, 'referral')).audience.own).toMatch(/switched off/);
  });
});

describe('the referral programme’s page', () => {
  async function programme() {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeReferral(rest.id, { rewardCap: 5 });
    return rest;
  }

  it('carries its limit, its funnel and its messages', async () => {
    const rest = await programme();

    const data = await pageOf(rest, 'referral');

    expect(data).toMatchObject({
      maxOffers: 1,
      reviewChannels: null,
      referral: { cap: 5, capMax: 50, stats: { invited: 0, joined: 0, qualified: 0 } }
    });
    expect(data.stages.map((s) => s.label)).toEqual([
      'Referral invite',
      'Referral reward',
      'Reminder'
    ]);
    expect((await pageOf(rest)).referral).toBeNull();
  });

  it('saves a reward limit from 1 to 50, and only on the programme', async () => {
    const rest = await programme();

    expect(await post('saveCap', rest, { cap: '8' }, 'referral')).toEqual({ capSaved: true });
    expect((await rowOf(rest.id, 'referral')).rewardCap).toBe(8);

    for (const bad of ['0', '51', '2.5', '', 'lots']) {
      expect(await post('saveCap', rest, { cap: bad }, 'referral')).toMatchObject({ status: 400 });
    }
    expect(await post('saveCap', rest, { cap: '9' })).toMatchObject({ status: 400 });
    expect((await rowOf(rest.id, 'referral')).rewardCap).toBe(8);
  });

  it('can be switched off and on again', async () => {
    const rest = await programme();
    expect(await post('toggle', rest, {}, 'referral')).toEqual({ active: false });
    expect(await post('toggle', rest, {}, 'referral')).toEqual({ active: true });
  });
});
