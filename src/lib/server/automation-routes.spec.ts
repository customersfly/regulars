import type { RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeAutomation,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeTemplate,
  makeWelcome
} from '../../tests/support/seed';
import { findCampaign } from './offers';
import { automationActions, automationPageData, automationTypeFrom } from './automation-routes';
import { ownerStats } from './dashboard-stats';
import { campaign } from './db/schema';
import { findWelcomeCampaign, type AutomationType } from './offers';

/**
 * One automation's own page — its offer text, its on/off, and its text
 * switches.
 *
 * The route is wiring: every rule these check lives in the factory, reached
 * through the `resolve` that names the restaurant, so these exercise the
 * factory directly rather than the page. They moved here from `broadcast-routes.spec.ts`
 * with the actions themselves, when the automations got pages of their own.
 */

const REST = {
  id: '',
  timezone: 'America/New_York',
  pausedAt: null as Date | null,
  googleReviewUrl: null as string | null,
  redemption: 'online'
};

// `resolve` stays a closure rather than a plain rest object because one test
// needs it to throw, the way requireMembership does for a non-member.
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
  // The set's first offer unless a caller names another — which is what
  // `ensureCampaign` and the admin form mean by "the offer" too.
  const found = await findCampaign(restaurantId, type);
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
  it('accepts the two that exist', () => {
    expect(automationTypeFrom('welcome')).toBe('welcome');
    expect(automationTypeFrom('birthday')).toBe('birthday');
  });

  it('404s on anything else rather than matching no row', () => {
    // The segment is attacker-controlled and reaches a `campaign.type`
    // comparison. Cast instead of checked, an unknown value would render an
    // empty page that reads as a provisioning fault.
    expect(() => automationTypeFrom('broadcast')).toThrow();
    expect(() => automationTypeFrom(undefined)).toThrow();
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
    expect((await findCampaign(rest.id, 'welcome'))?.orderingUrl).toBe(
      'https://order.example/items/tiramisu'
    );

    const refused = (await save(rest.id, 'A free tiramisù', 'welcome', {
      orderingUrl: 'not a link'
    })) as { status: number; data: { message: string } };
    expect(refused.status).toBe(400);
    expect(refused.data.message).toContain('full http(s) address');

    // The form shows the field, so an emptied box means "back to the
    // ordering page" — unlike the admin form, which never mentions it and
    // leaves it alone.
    await save(rest.id, 'A free tiramisù', 'welcome', { orderingUrl: '' });
    expect((await findCampaign(rest.id, 'welcome'))?.orderingUrl).toBeNull();
  });

  it('leaves the link alone when the form never carried the field', async () => {
    // A counter restaurant's page does not render the Link field, since it has
    // no online door. Its save must not read that absence as "clear it": the
    // link may have been set while the restaurant was `both`, and it is what
    // the online door lands on if the mode is ever switched back.
    const rest = await makeRestaurant({ redemption: 'in-store' });
    await makeWelcome(rest.id);
    await save(rest.id, 'A free tiramisù', 'welcome', {
      orderingUrl: 'https://order.example/items/tiramisu'
    });

    await save(rest.id, 'A free tiramisù, reworded');

    expect((await findCampaign(rest.id, 'welcome'))?.orderingUrl).toBe(
      'https://order.example/items/tiramisu'
    );
  });

  it('rewrites the text future guests will receive', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await save(rest.id, 'A free tiramisù on your next visit');

    expect((await findWelcomeCampaign(rest.id))?.description).toBe(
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
    // The refusal has to be a refusal, not a blanking.
    expect((await findWelcomeCampaign(rest.id))?.description).toBe(template.description);
  });

  it('does not switch a draft on by saving its wording', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);

    await save(rest.id, 'A free dessert to celebrate your birthday', 'birthday');

    expect((await channelsFor(rest.id, 'birthday')).status).toBe('draft');
  });

  it('writes nothing when the restaurant cannot be resolved', async () => {
    // What a non-member's POST looks like from here: `requireMembership` throws
    // before the action reaches its own body. Asserting the write is behind
    // that call rather than beside it.
    const rest = await makeRestaurant();
    const { template } = await makeWelcome(rest.id);
    const actions = actionsFor(async () => {
      throw new Error('not yours');
    });

    await expect(
      actions.saveOffer(eventPosting({ description: 'Sneaky rewrite', templateId: template.id }))
    ).rejects.toThrow('not yours');
    expect((await findWelcomeCampaign(rest.id))?.description).toBe(template.description);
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
    // A restaurant that stopped sending it would take signups and give nothing
    // back. The page renders no control for this, so what is being pinned is
    // that a crafted post gets the same answer.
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
    const found = await findCampaign(restaurantId, 'welcome');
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
    // The first offer stays the one `ensureCampaign` and the admin form edit.
    expect((await findWelcomeCampaign(rest.id))?.description).toBe('A free starter');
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

    const { offers } = (await findCampaign(rest.id, 'welcome'))!;
    await offerAction('retireOffer', rest.id, { templateId: offers[4].id });
    expect(await offerAction('addOffer', rest.id, { description: 'Offer 6' })).toMatchObject({
      added: true
    });
  });

  it('refuses to add a second birthday present', async () => {
    // One present, and the page draws no Add button — this is what makes that
    // a rule rather than a missing control.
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
    const { offers } = (await findCampaign(rest.id, 'welcome'))!;

    await offerAction('moveOffer', rest.id, { templateId: offers[2].id, direction: 'up' });
    expect(await setOf(rest.id)).toEqual(['First', 'Third', 'Second']);

    await offerAction('moveOffer', rest.id, { templateId: offers[2].id, direction: 'down' });
    expect(await setOf(rest.id)).toEqual(['First', 'Second', 'Third']);

    // Already at the top: a success that writes nothing, because the button is
    // disabled there and reaching this is a stale page.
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
    const { offers } = (await findCampaign(rest.id, 'welcome'))!;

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
    // An automation that can issue nothing reads as absent, which turns the
    // signup page into a 500 — not something a tidy-up button may do.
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
    // The gate is on both, and for the same reason: two active birthday
    // offers is a state the job resolves by silently issuing the first.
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
    // The template id arrives from a hidden input, and every writer scopes its
    // WHERE by restaurant and campaign — so this is a miss, not a rewrite.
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
    // The whole reason each stage has its own column. A welcome text is asked
    // for at the moment a guest hands over their number; a reminder arrives
    // unprompted four days later; a review request follows a redemption.
    // Turning one on must not turn another on.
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
    // ...and the other two switches are exactly where they were.
    expect(after.channels).toBe('both');
    expect(after.review).toBe('email');

    await actions.toggleReviewText(eventPosting({}));
    expect((await channelsFor(rest.id, 'welcome')).review).toBe('both');
  });

  it('switches the birthday reminder texts, which that page now owns', async () => {
    // Birthday offers get reminders too (`STAGE_CAMPAIGN_TYPES`), so their
    // page carries the same switch and it writes the birthday row's own
    // column, not the welcome one's.
    const rest = await makeRestaurant();
    await makeBirthday(rest.id);
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }), 'birthday');

    expect(await actions.toggleReminderText(eventPosting({}))).toEqual({ reminderTexts: true });
    expect((await channelsFor(rest.id, 'birthday')).reminder).toBe('both');
  });

  it('refuses the review switch on an automation that sends no review request', async () => {
    // The review request is welcome-only. Writing `reviewChannels` on a
    // birthday row would set a column the job never reads there, and the page
    // renders no switch for it.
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
    // Still a draft: whether it texts and whether it sends at all are two
    // different questions, and this switch answers only the first.
    expect(row.status).toBe('draft');
  });

  it('says so rather than conjuring a campaign that was never provisioned', async () => {
    const rest = await makeRestaurant();
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    expect(await actions.toggleText(eventPosting({}))).toMatchObject({ status: 404 });
  });

  it('fails loudly on a text-only campaign rather than reporting a change', async () => {
    // The refusal used to return the unchanged value, which the action could
    // not tell from a success — so the page toasted "switched off" over a
    // campaign that was still texting, and the switch snapped back. A refusal
    // the UI cannot distinguish from a success is worse than the state it is
    // protecting.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'sms' });
    const actions = actionsFor(async () => ({ ...REST, id: rest.id }));

    const result = await actions.toggleText(eventPosting({}));

    expect(result).toMatchObject({ status: 409 });
    expect((result as { data: { message: string } }).data.message).toMatch(/text only/i);
    // And nothing moved.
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
    // Both pages belong to one dashboard, so the welcome automation's panel and
    // the owner dashboard's click-through tile must be counting the same rows —
    // two answers to "how many links got used?" on two pages of one product is
    // a bug report, whichever is right.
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
    const dashboard = await ownerStats(rest);

    expect(data.stats.issued).toBe(3);
    expect(data.stats.clicked).toBe(2);
    expect(data.stats.rate).toBe(2 / 3);
    expect(data.stats.issued).toBe(dashboard.issued);
    expect(data.stats.clicked).toBe(dashboard.clicked);
    expect(data.stats.rate).toBe(dashboard.clickRate);
  });

  it('renders every stage of the welcome sequence', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {
      channels: 'both',
      reminderChannels: 'both',
      reviewChannels: 'both'
    });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.preview?.stages.map((s) => s.label)).toEqual([
      'Welcome offer',
      'Reminder',
      'Review request'
    ]);
    // Every stage carries a real subject and a body — the point of the page is
    // that these come out of the send's own template functions.
    for (const stage of data.preview!.stages) {
      expect(stage.email.subject).toBeTruthy();
      expect(stage.email.html).toContain('<!doctype html>');
      expect(stage.sms?.body).toBeTruthy();
    }
  });

  it('shows no text for a stage whose own channel is off, and only that stage', async () => {
    // The panel says why rather than rendering a message that will not be
    // sent — and each stage answers from its own column, which is the split:
    // reminder texts off must not silence the review request's preview.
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

    expect(data.preview?.stages.map((s) => s.label)).toEqual(['Birthday offer', 'Reminder']);
    expect(data.copy.hasReminder).toBe(true);
    expect(data.copy.hasReview).toBe(false);
    expect(data.copy.canSwitchOff).toBe(true);
  });

  it('previews the birthday reminder text from the birthday row’s own column', async () => {
    const rest = await makeRestaurant();
    await makeBirthday(rest.id, { channels: 'email', reminderChannels: 'both' });

    const data = await automationPageData(rest, 'birthday', ORIGIN);

    const [own, reminder] = data.preview!.stages;
    // The offer itself is email-only while its reminder texts — two columns.
    expect(own.sms).toBeNull();
    expect(reminder.sms).not.toBeNull();
  });

  it('marks the review request unsendable without a Google review link', async () => {
    // `canRequestReview` refuses without somewhere to send the guest, so the
    // stage renders and never sends. Showing it unmarked would promise a
    // message the restaurant does not make.
    const rest = await makeRestaurant({ googleReviewUrl: null });
    await makeWelcome(rest.id);

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    const review = data.preview!.stages.find((s) => s.label === 'Review request')!;
    expect(review.blocked).toMatch(/Google review link/i);
    // The two that do send say nothing.
    expect(data.preview!.stages.filter((s) => s.blocked !== null)).toHaveLength(1);
  });

  it('leaves the review request unmarked once there is somewhere to send', async () => {
    const rest = await makeRestaurant({ googleReviewUrl: 'https://g.page/r/xyz' });
    await makeWelcome(rest.id);

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    expect(data.preview!.stages.every((s) => s.blocked === null)).toBe(true);
  });

  it('reports a paused restaurant as paused', async () => {
    // Every send is gated on `pausedAt`, so a page reading "Active" over a full
    // set of previews would tell the owner their guests are getting mail that
    // is not going out.
    const rest = await makeRestaurant({ pausedAt: new Date() });
    await makeWelcome(rest.id);

    expect((await automationPageData(rest, 'welcome', ORIGIN)).paused).toBe(true);
    expect((await automationPageData(await open(), 'welcome', ORIGIN)).paused).toBe(false);
  });

  it('describes who a text switch reaches, without claiming the whole list', async () => {
    // The dialog used to be fed the entire SMS-consented audience, which none
    // of these switches sends to: the welcome text goes out at signup, so it
    // reaches nobody already on the list.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeCustomer(rest.id, { smsConsentAt: new Date() });

    const welcome = await automationPageData(rest, 'welcome', ORIGIN);
    expect(welcome.smsAudience).toMatch(/not texted by this/i);
    expect(welcome.smsAudience).toMatch(/joined in the last 30 days/i);

    await makeBirthday(rest.id);
    const birthday = await automationPageData(rest, 'birthday', ORIGIN);
    expect(birthday.smsAudience).toMatch(/birthday on file/i);
    expect(birthday.smsAudience).toMatch(/one text a year/i);
  });

  it('warns that the reminder switch texts guests already in the window', async () => {
    // The bug this pins. `runSequence` selects offers already inside the
    // reminder window and sends whichever leg is still owed, so the instant
    // `reminderChannels` allows SMS those guests are owed a text and the next
    // hourly pass sends it. Reusing the welcome switch's copy here told the
    // owner the exact opposite — that nobody already on the list is affected.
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
    // ...and it must not repeat the welcome switch's claim.
    expect(data.reminderAudience).not.toMatch(/not texted by this/i);
    // The welcome switch's own copy is untouched and still correct.
    expect(data.smsAudience).toMatch(/not texted by this/i);
    // The reminder does not leak into the review switch's answer: that guest
    // has not redeemed, so the review switch reaches nobody yet.
    expect(data.reviewAudience).toMatch(/Nobody is currently owed a review text/i);
  });

  it('counts a guest whose click is in the review window against that switch alone', async () => {
    // A click a day and a half old sits inside the review window. With texts
    // off, no SMS row was written, so this guest really is owed one the moment
    // the column flips, and the next hourly pass sends it.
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
    // The redemption is the other engagement signal, and the dialog prices
    // the same select the job runs — so a guest who redeemed at the counter a
    // day and a half ago is owed the text just as a guest who clicked is, and
    // is out of the reminder window just the same.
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
    // `canRequestReview` refuses every send without a Google review link, so
    // the dialog must not promise that texts start the moment a guest redeems
    // — the preview already marks the stage unsendable, and the dialog has
    // to agree with it. This guest's click is inside the window and would
    // otherwise be counted.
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
    // A boolean collapsed 'sms' into "texts: true", and the page drew that as
    // "Email and text" while a hardcoded row underneath announced email was on
    // — over a campaign that sends no email at all. Both halves have to come
    // from the column.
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
    // "Every guest on your list has one" is true of the welcome offer and false
    // of the birthday offer, which reaches only guests who gave a birthday.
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
    // /demo/messages learned this the hard way. `/go/sample` is a fraction of
    // the length of a real tracked link, so a preview built on it keeps
    // description text the send has to clamp and reports a segment count no
    // real message has.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'both' });

    const data = await automationPageData(rest, 'welcome', ORIGIN);

    const body = data.preview!.stages[0].sms!.body;
    expect(body).not.toContain('/go/sample');
    expect(body).toMatch(/\/go\/[A-Za-z0-9_-]{8,}/);
  });
});
