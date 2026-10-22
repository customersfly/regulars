import { describe, expect } from 'vitest';
import { campaign, type Restaurant } from '#lib/server/db/schema.js';
import { findRow } from '../../../../../tests/support/db';
import { routeEvent, settle } from '../../../../../tests/support/requests';
import { PREVIEW_ORIGIN } from '../../../../../tests/support/sms-fixtures';
import {
  makeBroadcast,
  makeCustomer,
  makeRestaurant,
  makeTemplate
} from '../../../../../tests/support/seed';
import { test } from '../../../../../tests/support/test';
import { actions, load } from './+page.server';

// Saving, cancelling and deleting a broadcast are `broadcasts.ts`'s rules
// (broadcasts.spec); this spec keeps what the composer itself decides.

const PRODUCTION = 'https://customersfly.com';

/**
 * An event on the composer. The SMS budget is measured against the host the
 * offer link will carry, so the origin is production's unless a spec says otherwise.
 */
async function eventFor(
  user: unknown,
  rest: Restaurant,
  campaignId: string,
  fields?: Record<string, string>,
  origin = PRODUCTION
) {
  const event = await routeEvent('/dashboard/[slug]/campaigns/[campaignId]', {
    user,
    params: { slug: rest.slug, campaignId },
    fields
  });
  return { ...event, url: new URL(event.url.pathname, origin) };
}

async function pageOf(user: unknown, rest: Restaurant, campaignId: string) {
  const event = await eventFor(user, rest, campaignId);
  return settle(() => load(event as unknown as Parameters<typeof load>[0]));
}

async function post(
  user: unknown,
  action: keyof typeof actions,
  rest: Restaurant,
  campaignId: string,
  fields: Record<string, string> = {},
  origin?: string
) {
  const event = await eventFor(user, rest, campaignId, fields, origin);
  return settle(() => actions[action](event as unknown as Parameters<typeof actions.save>[0]));
}

type Page = Awaited<ReturnType<typeof load>>;

const draft = (over: Record<string, string> = {}) => ({
  name: 'Summer special',
  channels: 'email',
  subject: 'A treat for you',
  body: 'Come by this week.',
  smsBody: '',
  templateId: '',
  ...over
});

const saved = { kind: 'data', data: { saved: true } };

describe('the composer', () => {
  test('opens a blank draft on email, and 404s on another restaurant’s campaign', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    const theirs = await makeBroadcast((await makeRestaurant()).id);

    const blank = await pageOf(admin, rest, 'new');
    const foreign = await pageOf(admin, rest, theirs.id);

    expect(blank).toMatchObject({
      kind: 'data',
      data: { broadcast: { id: '', channels: 'email', status: 'draft' }, previewHtml: '' }
    });
    expect(foreign).toMatchObject({ kind: 'error', status: 404 });
  });

  test('prices the text per library offer, codes and all', async ({ admin }) => {
    const rest = await makeRestaurant();
    const plain = await makeTemplate(rest.id);
    const coded = await makeTemplate(rest.id, { promoCode: 'WINGS50' });

    const { smsBudget } = ((await pageOf(admin, rest, 'new')) as { data: Page }).data;

    expect(smsBudget.byTemplate[plain.id]).toBeLessThan(smsBudget.withoutOffer);
    expect(smsBudget.byTemplate[coded.id]).toBeLessThan(smsBudget.byTemplate[plain.id]);
    expect(smsBudget.withOfferFloor).toBeLessThanOrEqual(smsBudget.byTemplate[coded.id]);
  });
});

describe('saving a draft', () => {
  test('creates a new one at its own address, then updates it in place', async ({ admin }) => {
    const rest = await makeRestaurant();

    const created = await post(admin, 'save', rest, 'new', draft());
    const id = created.kind === 'redirect' ? created.location.split('/').at(-1)! : '';
    const updated = await post(admin, 'save', rest, id, draft({ subject: 'Changed' }));

    expect(created).toEqual({
      kind: 'redirect',
      status: 303,
      location: `/dashboard/${rest.slug}/campaigns/${id}`
    });
    expect(updated).toMatchObject(saved);
    expect(await findRow(campaign, id)).toMatchObject({ type: 'broadcast', subject: 'Changed' });
  });

  test('reads an unrecognised channel as email: a typo must not start texting a list', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    await post(admin, 'save', rest, broadcast.id, draft({ channels: 'carrier-pigeon' }));

    expect((await findRow(campaign, broadcast.id)).channels).toBe('email');
  });

  test('asks for what each channel needs, and only that', async ({ admin }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    const save = (over: Record<string, string>) =>
      post(admin, 'save', rest, broadcast.id, draft(over));
    const refusal = (about: RegExp) => ({ kind: 'fail', status: 400, data: { message: about } });

    expect(await save({ name: '' })).toMatchObject(refusal(/name/));
    expect(await save({ subject: '' })).toMatchObject(refusal(/subject/));
    expect(await save({ body: '' })).toMatchObject(refusal(/email/));
    expect(await save({ channels: 'both' })).toMatchObject(refusal(/text message/));
    // A text-only save carries the email draft hidden; it is neither required nor measured.
    expect(
      await save({ channels: 'sms', subject: 'x'.repeat(200), body: '', smsBody: 'Wings tonight.' })
    ).toMatchObject(saved);
    // And going back to email keeps the text copy.
    await save({ channels: 'email', smsBody: 'Wings tonight.' });
    expect((await findRow(campaign, broadcast.id)).smsBody).toBe('Wings tonight.');
  });

  test('refuses a text that would not fit one message, measured on this host', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    const offer = await makeTemplate(rest.id, { promoCode: 'WINGS50' });
    const save = (smsBody: string, templateId = '', origin?: string) =>
      post(
        admin,
        'save',
        rest,
        broadcast.id,
        draft({ channels: 'both', smsBody, templateId }),
        origin
      );
    const tooLong = { kind: 'fail', status: 400 };

    expect(await save('x'.repeat(200))).toMatchObject(tooLong);
    // An offer's link and code come out of the same message.
    expect(await save('x'.repeat(100))).toMatchObject(saved);
    expect(await save('x'.repeat(100), offer.id)).toMatchObject(tooLong);
    // Inside production's budget, outside a preview's longer host.
    expect(await save('x'.repeat(40), offer.id)).toMatchObject(saved);
    expect(await save('x'.repeat(40), offer.id, PREVIEW_ORIGIN)).toMatchObject(tooLong);
  });
});

describe('sending', () => {
  test('schedules at the restaurant’s reading of the picked time', async ({ admin }) => {
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    // Next August, so the time is always ahead and always in daylight saving.
    const year = new Date().getUTCFullYear() + 1;

    const outcome = await post(admin, 'start', rest, broadcast.id, {
      scheduledFor: `${year}-08-15T18:00`
    });

    expect(outcome).toMatchObject({ kind: 'data', data: { started: true, scheduled: true } });
    const row = await findRow(campaign, broadcast.id);
    expect(row.status).toBe('scheduled');
    // 6 PM in New York in August is 22:00 UTC, not 18:00.
    expect(row.scheduledFor?.toISOString()).toBe(`${year}-08-15T22:00:00.000Z`);
  });

  test('refuses an unreadable send time, and explains a refused start', async ({ admin }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    const unreadable = await post(admin, 'start', rest, broadcast.id, {
      scheduledFor: 'tomorrow-ish'
    });
    const nobody = await post(admin, 'start', rest, broadcast.id, { scheduledFor: '' });

    expect(unreadable).toMatchObject({ kind: 'fail', status: 400 });
    // `startBroadcast`'s reason, worded for the owner: the list is empty.
    expect(nobody).toMatchObject({ kind: 'fail', status: 400, data: { message: /empty/ } });
    expect((await findRow(campaign, broadcast.id)).status).toBe('draft');
  });

  test('sends a test email to one address, and refuses a bad one', async ({ admin, email }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    const refused = await post(admin, 'test', rest, broadcast.id, { to: 'nope' });
    const tested = await post(admin, 'test', rest, broadcast.id, { to: 'Owner@Example.test' });

    expect(refused).toMatchObject({ kind: 'fail', status: 400 });
    expect(tested).toEqual({
      kind: 'data',
      status: 200,
      data: { tested: true, to: 'owner@example.test' }
    });
    expect(email.sendEmail.mock.calls.map((call) => call[0])).toEqual(['owner@example.test']);
  });
});
