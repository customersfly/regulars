import { and, eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { campaign, type Restaurant } from '#lib/server/db/schema.js';
import { dashboardStats } from '#lib/server/dashboard.js';
import { findAutomation, type AutomationType } from '#lib/server/automations.js';
import { ago, DAY } from '../../../../../../tests/support/clock';
import { testDb } from '../../../../../../tests/support/db';
import { remote, routeEvent, settle } from '../../../../../../tests/support/requests';
import {
  makeAutomation,
  makeCustomer,
  makeOffer,
  makeReferral,
  makeRestaurant,
  makeWelcome
} from '../../../../../../tests/support/seed';
import { test } from '../../../../../../tests/support/test';
import type { RemoteForm, RemoteFormInput } from '$app/server';
import { load } from './+page.server';
import {
  addOffer,
  moveOffer,
  restoreOffer,
  retireOffer,
  saveCap,
  saveOffer,
  toggle,
  toggleReminderText,
  toggleReviewText,
  toggleText
} from './automations.remote';

// What a text switch's confirmation counts is `countOwedTexts`'s (stages.spec);
// the reward limit's rules are `rewardCapProblem` and `setRewardCap`'s (referrals.spec).
// Every offer form posts its code box, empty or not, so an offer's post carries `promoCode`.

async function pageOf(user: unknown, rest: Restaurant, type: AutomationType = 'welcome') {
  const event = await routeEvent('/dashboard/[slug]/campaigns/automations/[type]', {
    user,
    params: { slug: rest.slug, type }
  });
  return load(event as unknown as Parameters<typeof load>[0]);
}

/** Posts one of the automation's forms, naming the restaurant and the type as the page does. */
function post<Input extends RemoteFormInput, Output>(
  user: unknown,
  form: RemoteForm<Input, Output>,
  rest: Restaurant,
  fields: Record<string, string> = {},
  type: string = 'welcome'
) {
  // Values unchecked, as a browser posts them.
  return remote(form, { slug: rest.slug, type, ...fields } as never, { user });
}

const ok = { kind: 'data', data: { ok: true } };
/** A refusal of the request as a whole: the page's alert says it. */
const refusal = { kind: 'invalid', issues: [{ path: [] }] };
/** A refusal of one field's value. */
const refusedField = (field: string) => ({ kind: 'invalid', issues: [{ path: [field] }] });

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

/** The offer set as a guest is shown it. */
async function setOf(restaurantId: string, type: AutomationType = 'welcome') {
  return ((await findAutomation(restaurantId, type))?.offers ?? []).map((o) => o.description);
}

const offersOf = async (restaurantId: string, type: AutomationType = 'welcome') =>
  (await findAutomation(restaurantId, type))!.offers;

describe('an automation page', () => {
  test.for([
    ['a type that is not an automation', 'broadcast'],
    ['an automation never provisioned', 'birthday']
  ] as const)('404s on %s', async ([, type], { admin }) => {
    const rest = await makeRestaurant();

    expect(await settle(() => pageOf(admin, rest, type as AutomationType))).toMatchObject({
      kind: 'error',
      status: 404
    });
  });

  test('reports the same click figures the dashboard tile does', async ({ admin }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (const clicked of [true, true, false]) {
      const guest = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
        clicked ? { clickedAt: new Date() } : {}
      );
    }

    const { stats } = await pageOf(admin, rest);
    const tile = await dashboardStats(rest);

    expect(stats).toMatchObject({ issued: 3, clicked: 2, rate: 2 / 3 });
    expect(stats).toMatchObject({ issued: tile.issued, clicked: tile.clicked, rate: tile.rate });
  });

  test('renders every stage of the welcome, each through the send’s own templates', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'email',
      reviewChannels: 'both'
    });

    const { stages } = await pageOf(admin, rest);

    expect(stages.map((s) => s.label)).toEqual(['Welcome offer', 'Reminder', 'Review request']);
    for (const stage of stages) expect(stage.email.html).toContain('<!doctype html>');
    // Each stage's text follows its own column.
    expect(stages.map((s) => s.sms !== null)).toEqual([true, false, true]);
    // Measured against a real-length link, not a short placeholder.
    expect(stages[0].sms!.body).toMatch(/\/go\/[A-Za-z0-9_-]{8,}/);
  });

  test('gives the birthday its offer and its reminder, from its own row', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id, { channels: 'email', reminderChannels: 'both' });

    const data = await pageOf(admin, rest, 'birthday');

    expect(data.stages.map((s) => [s.label, s.sms !== null])).toEqual([
      ['Birthday offer', false],
      ['Reminder', true]
    ]);
    expect(data).toMatchObject({
      canSwitchOff: true,
      reviewChannels: null,
      audience: { review: null }
    });
  });

  test('carries the referral programme’s limit, funnel and messages, and only on its page', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeReferral(rest.id, { rewardCap: 5 });

    const data = await pageOf(admin, rest, 'referral');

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
    expect((await pageOf(admin, rest)).referral).toBeNull();
  });

  test('marks the review request unsendable without a Google review link', async ({ admin }) => {
    const rest = await makeRestaurant({ googleReviewUrl: null });
    await makeWelcome(rest.id);

    const { stages } = await pageOf(admin, rest);

    expect(stages.map((s) => [s.label, s.blocked !== null])).toEqual([
      ['Welcome offer', false],
      ['Reminder', false],
      ['Review request', true]
    ]);
  });

  test('words who each text switch would reach, counted from its stage', async ({ admin }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    // Five days old and unused: inside the reminder window.
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { issuedAt: ago(5 * DAY) }
    );

    const { audience } = await pageOf(admin, rest);

    expect(audience).toEqual({
      own: expect.any(String),
      reminder: expect.stringMatching(/^1 guest is /),
      review: expect.stringMatching(/^Nobody /)
    });
  });
});

describe('editing an automation offer', () => {
  test('rewrites the text future guests get, and its own link', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const [{ id: templateId }] = await offersOf(rest.id);
    const edit = (orderingUrl: string) =>
      post(admin, saveOffer, rest, {
        promoCode: '',
        templateId,
        description: 'A free tiramisù',
        orderingUrl
      });

    const linked = await edit('https://order.example/items/tiramisu');
    const stored = (await offersOf(rest.id))[0];
    const refused = await edit('not a link');
    // An emptied box means "back to the ordering page".
    await edit('');

    expect(linked).toMatchObject(ok);
    expect(stored).toMatchObject({
      description: 'A free tiramisù',
      orderingUrl: 'https://order.example/items/tiramisu'
    });
    expect(refused).toMatchObject(refusedField('orderingUrl'));
    expect((await offersOf(rest.id))[0].orderingUrl).toBeNull();
  });

  test('leaves the link alone when the form never carried the field', async ({ admin }) => {
    // An in-store restaurant's form has no Link field; absence is not "clear it".
    const rest = await makeRestaurant({ redemption: 'in-store' });
    await makeWelcome(rest.id, {}, [{ orderingUrl: 'https://order.example/items/tiramisu' }]);
    const [{ id: templateId }] = await offersOf(rest.id);

    await post(admin, saveOffer, rest, { promoCode: '', templateId, description: 'Reworded' });

    expect((await offersOf(rest.id))[0]).toMatchObject({
      description: 'Reworded',
      orderingUrl: 'https://order.example/items/tiramisu'
    });
  });

  test('refuses an empty offer and changes nothing', async ({ admin }) => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    const outcome = await post(admin, saveOffer, rest, {
      promoCode: '',
      templateId: template.id,
      description: '   '
    });

    expect(outcome).toMatchObject(refusedField('description'));
    expect(await setOf(rest.id)).toEqual([template.description]);
  });

  test('does not switch a draft on by saving its wording', async ({ admin }) => {
    const rest = await makeRestaurant();
    const template = await makeBirthday(rest.id);

    await post(
      admin,
      saveOffer,
      rest,
      { templateId: template.id, description: 'A free dessert', promoCode: '' },
      'birthday'
    );

    expect((await rowOf(rest.id, 'birthday')).status).toBe('draft');
  });

  test('matches nothing for an offer belonging to another restaurant', async ({ admin }) => {
    const mine = await makeRestaurant();
    await makeWelcome(mine.id);
    const theirs = await makeRestaurant();
    const { template } = await makeWelcome(theirs.id, {}, [{ description: 'Theirs' }]);

    const saved = await post(admin, saveOffer, mine, {
      promoCode: '',
      templateId: template.id,
      description: 'Sneaky'
    });
    const retired = await post(admin, retireOffer, mine, { templateId: template.id });

    expect(saved).toMatchObject(refusal);
    expect(retired).toMatchObject(refusal);
    expect(await setOf(theirs.id)).toEqual(['Theirs']);
  });
});

describe('an automation’s offer set', () => {
  test('adds offers to the end, up to five, and retiring one makes room', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'Offer 1' }]);
    for (const description of ['Offer 2', 'Offer 3', 'Offer 4', 'Offer 5']) {
      expect(await post(admin, addOffer, rest, { promoCode: '', description })).toMatchObject(ok);
    }

    const full = await post(admin, addOffer, rest, { promoCode: '', description: 'Offer 6' });
    await post(admin, retireOffer, rest, { templateId: (await offersOf(rest.id))[4].id });
    const roomAgain = await post(admin, addOffer, rest, { promoCode: '', description: 'Offer 6' });

    expect(full).toMatchObject(refusal);
    expect(roomAgain).toMatchObject(ok);
    expect(await setOf(rest.id)).toEqual(['Offer 1', 'Offer 2', 'Offer 3', 'Offer 4', 'Offer 6']);
  });

  test('holds the birthday and the referral reward to one offer, added or restored', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    const birthday = await makeBirthday(rest.id);
    await makeReferral(rest.id);

    for (const type of ['birthday', 'referral'] as const) {
      expect(
        await post(admin, addOffer, rest, { promoCode: '', description: 'A second' }, type)
      ).toMatchObject(refusal);
    }
    expect(
      await post(admin, restoreOffer, rest, { templateId: birthday.id }, 'birthday')
    ).toMatchObject(refusal);
  });

  test('moves an offer up and down, and does nothing at the ends', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);
    const [first, , third] = await offersOf(rest.id);
    const move = (templateId: string, direction: string) =>
      post(admin, moveOffer, rest, { templateId, direction });

    await move(third.id, 'up');
    expect(await setOf(rest.id)).toEqual(['First', 'Third', 'Second']);

    await move(third.id, 'down');
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);

    expect(await move(first.id, 'up')).toMatchObject(ok);
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);

    expect(await move(first.id, 'sideways')).toMatchObject(refusedField('direction'));
  });

  test('retires an offer, keeps it listed as retired, and puts it back at the end', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);
    const [first] = await offersOf(rest.id);

    expect(await post(admin, retireOffer, rest, { templateId: first.id })).toMatchObject(ok);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third']);
    expect((await pageOf(admin, rest)).retired.map((o) => o.description)).toEqual(['First']);

    expect(await post(admin, restoreOffer, rest, { templateId: first.id })).toMatchObject(ok);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third', 'First']);
  });

  // Regression, 59dfae04: an automation cannot be left with nothing to send.
  test('refuses to retire the last offer, which would leave nothing to send', async ({ admin }) => {
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);

    const outcome = await post(admin, retireOffer, rest, { templateId: template.id });

    // The refusal says why, so the owner knows to add another first.
    expect(outcome).toMatchObject({
      kind: 'invalid',
      issues: [{ path: [], message: expect.any(String) }]
    });
    expect(await setOf(rest.id)).toHaveLength(1);
  });
});

describe('switching an automation on and off', () => {
  test('turns the birthday offer on and off again, from the stored state', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    const on = await post(admin, toggle, rest, {}, 'birthday');
    const whileOn = (await rowOf(rest.id, 'birthday')).status;
    const off = await post(admin, toggle, rest, {}, 'birthday');

    expect(on).toMatchObject({ kind: 'data', data: { active: true } });
    expect(whileOn).toBe('active');
    expect(off).toMatchObject({ kind: 'data', data: { active: false } });
    expect((await rowOf(rest.id, 'birthday')).status).toBe('draft');
  });

  test('refuses to switch the welcome offer off', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect(await post(admin, toggle, rest)).toMatchObject(refusal);
    expect((await rowOf(rest.id, 'welcome')).status).toBe('active');
  });

  test('says so rather than conjuring a campaign that was never provisioned', async ({ admin }) => {
    const rest = await makeRestaurant();

    expect(await post(admin, toggle, rest, {}, 'birthday')).toMatchObject(refusal);
    expect(await post(admin, toggleText, rest)).toMatchObject(refusal);
  });
});

describe('the text switches', () => {
  test('turns each welcome stage’s texts on its own switch', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'email',
      reviewChannels: 'email'
    });

    expect(await post(admin, toggleText, rest)).toMatchObject({
      kind: 'data',
      data: { texts: false }
    });
    await post(admin, toggleReminderText, rest);
    expect(await rowOf(rest.id, 'welcome')).toMatchObject({
      channels: 'email',
      reminderChannels: 'both',
      reviewChannels: 'email'
    });

    await post(admin, toggleReviewText, rest);
    await post(admin, toggleText, rest);
    expect(await rowOf(rest.id, 'welcome')).toMatchObject({
      channels: 'both',
      reminderChannels: 'both',
      reviewChannels: 'both'
    });
  });

  test('switches the birthday’s own and reminder texts, never its on and off', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    await post(admin, toggleText, rest, {}, 'birthday');
    await post(admin, toggleReminderText, rest, {}, 'birthday');

    expect(await rowOf(rest.id, 'birthday')).toMatchObject({
      channels: 'both',
      reminderChannels: 'both',
      status: 'draft'
    });
  });

  test('refuses the review switch on an automation that sends no review request', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    expect(await post(admin, toggleReviewText, rest, {}, 'birthday')).toMatchObject(refusal);
    expect((await rowOf(rest.id, 'birthday')).reviewChannels).toBe('both');
  });

  test('fails loudly on a text-only campaign rather than reporting a change', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'sms' });

    expect(await post(admin, toggleText, rest)).toMatchObject(refusal);
    expect((await rowOf(rest.id, 'welcome')).channels).toBe('sms');
  });
});

describe('naming the automation', () => {
  test('refuses a type that is not an automation, as the page 404s on one', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect(await post(admin, toggleText, rest, {}, 'broadcast')).toMatchObject(
      refusedField('type')
    );
    expect((await rowOf(rest.id, 'welcome')).channels).toBe('email');
  });
});

describe('the reward limit', () => {
  test.for([
    ['saves a whole number in range', { cap: 7 }, 'referral', 'saved'],
    ['refuses an empty box on its field', {}, 'referral', 'cap'],
    ['refuses a limit on an automation that has none', { cap: 7 }, 'welcome', 'form']
  ] as const)('%s', async ([, fields, type, outcome], { admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeReferral(rest.id, { rewardCap: 5 });

    const saved = await remote(saveCap, { slug: rest.slug, type, ...fields }, { user: admin });

    if (outcome === 'saved') expect(saved).toMatchObject({ kind: 'data', data: { saved: true } });
    else expect(saved).toMatchObject(outcome === 'cap' ? refusedField('cap') : refusal);
    expect((await rowOf(rest.id, 'referral')).rewardCap).toBe(outcome === 'saved' ? 7 : 5);
  });
});
