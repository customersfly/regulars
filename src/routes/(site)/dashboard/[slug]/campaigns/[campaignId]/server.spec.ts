import { describe, expect } from 'vitest';
import { campaign, type Restaurant } from '#lib/server/db/schema.js';
import { findRow } from '../../../../../../tests/support/db';
import { exhaustRateLimit } from '../../../../../../tests/support/rate-limit';
import { remote, routeEvent, settle } from '../../../../../../tests/support/requests';
import { PREVIEW_ORIGIN } from '../../../../../../tests/support/sms-fixtures';
import {
  makeBroadcast,
  makeCustomer,
  makeRestaurant,
  makeTemplate
} from '../../../../../../tests/support/seed';
import { test } from '../../../../../../tests/support/test';
import { load } from './+page.server';
import * as composer from './campaign.remote';

// Saving, cancelling and deleting a broadcast are `broadcasts.ts`'s rules
// (broadcasts.spec); this spec keeps what the composer itself decides.

const PRODUCTION = 'https://customersfly.com';

/**
 * The composer's own page. The SMS budget is measured against the host the
 * offer link will carry, so the origin is production's unless a spec says otherwise.
 */
const pageUrl = (rest: Restaurant, campaignId: string, origin = PRODUCTION) =>
  new URL(`/dashboard/${rest.slug}/campaigns/${campaignId}`, origin);

async function pageOf(user: unknown, rest: Restaurant, campaignId: string) {
  const event = await routeEvent('/dashboard/[slug]/campaigns/[campaignId]', {
    user,
    params: { slug: rest.slug, campaignId }
  });
  const onProduction = { ...event, url: pageUrl(rest, campaignId) };
  return settle(() => load(onProduction as unknown as Parameters<typeof load>[0]));
}

/** Submits one of the composer's forms from `campaignId`'s page as `user` (signed out without one). */
function post(
  user: unknown,
  form: keyof typeof composer,
  rest: Restaurant,
  campaignId: string,
  input: Record<string, string> = {}
) {
  // One signature for five forms: each takes the object Kit would build from its fields.
  return remote(composer[form] as typeof composer.save, input, {
    user,
    params: { slug: rest.slug, campaignId },
    path: pageUrl(rest, campaignId).pathname
  });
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
    const refusal = (about: RegExp) => ({
      kind: 'invalid',
      issues: [{ path: [], message: about }]
    });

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
    // Saved from the page on `origin`, the host the offer link will carry.
    const save = (smsBody: string, templateId = '', origin = PRODUCTION) =>
      remote(composer.save, draft({ channels: 'both', smsBody, templateId }), {
        user: admin,
        params: { slug: rest.slug, campaignId: broadcast.id },
        path: pageUrl(rest, broadcast.id).pathname,
        origin
      });
    const tooLong = { kind: 'invalid', issues: [{ message: /too long/ }] };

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

    expect(unreadable).toMatchObject({ kind: 'invalid', issues: [{ message: /send time/ }] });
    // `startBroadcast`'s reason, worded for the owner: the list is empty.
    expect(nobody).toMatchObject({ kind: 'invalid', issues: [{ message: /empty/ }] });
    expect((await findRow(campaign, broadcast.id)).status).toBe('draft');
  });

  test('sends a test email to one address, and refuses a bad one', async ({ admin, email }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    const refused = await post(admin, 'test', rest, broadcast.id, { to: 'nope' });
    const tested = await post(admin, 'test', rest, broadcast.id, { to: 'Owner@Example.test' });

    expect(refused).toMatchObject({ kind: 'invalid', issues: [{ message: /valid address/ }] });
    expect(tested).toEqual({
      kind: 'data',
      status: 200,
      data: { tested: true, to: 'owner@example.test' }
    });
    expect(email.sendEmail.mock.calls.map((call) => call[0])).toEqual(['owner@example.test']);
  });

  test('caps the test emails a restaurant can send in a day', async ({ admin, email }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    await exhaustRateLimit(`broadcast:${rest.id}:test`);

    const capped = await post(admin, 'test', rest, broadcast.id, { to: 'owner@example.test' });

    expect(capped).toMatchObject({ kind: 'invalid', issues: [{ message: /tomorrow/ }] });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

// The hook leaves remote calls alone, so each form checks the page's restaurant itself.
describe('the composer’s forms', () => {
  test.for(['save', 'start', 'cancel', 'remove', 'test'] as const)(
    '%s sends a signed-out caller to log in, and 404s for an owner of another restaurant',
    async (form, { owner }) => {
      const rest = await makeRestaurant();
      await makeCustomer(rest.id);
      const broadcast = await makeBroadcast(rest.id);
      // Every form's fields at once: each schema keeps only its own.
      const input = { ...draft(), scheduledFor: '', to: 'owner@example.test' };

      const signedOut = await post(undefined, form, rest, broadcast.id, input);
      const stranger = await post(owner, form, rest, broadcast.id, input);

      expect(signedOut).toMatchObject({
        kind: 'redirect',
        location: `/login?redirect=${encodeURIComponent(pageUrl(rest, broadcast.id).pathname)}`
      });
      expect(stranger).toMatchObject({ kind: 'error', status: 404 });
      expect(await findRow(campaign, broadcast.id)).toEqual(broadcast);
    }
  );
});
