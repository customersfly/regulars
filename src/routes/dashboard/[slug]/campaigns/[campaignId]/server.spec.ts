import { beforeEach, describe, expect, it } from 'vitest';
import { campaign } from '$lib/server/db/schema';
import { findRow, resetDb, testDb } from '../../../../../tests/support/db';
import { resetProviders, sentTo } from '../../../../../tests/support/providers';
import { routeEvent } from '../../../../../tests/support/requests';
import { PREVIEW_ORIGIN } from '../../../../../tests/support/sms-fixtures';
import { thrownBy } from '../../../../../tests/support/thrown';
import {
  makeBroadcast,
  makeCustomer,
  makeRestaurant,
  makeTemplate,
  makeUser
} from '../../../../../tests/support/seed';
import { actions, load } from './+page.server';

type Rest = Awaited<ReturnType<typeof makeRestaurant>>;
type ActionEvent = Parameters<(typeof actions)['save']>[0];

const ROUTE = '/dashboard/[slug]/campaigns/[campaignId]';

let admin: Awaited<ReturnType<typeof makeUser>>;

beforeEach(async () => {
  await resetDb();
  await resetProviders();
  admin = await makeUser({ role: 'admin' });
});

async function eventFor(
  rest: Rest,
  campaignId: string,
  fields?: Record<string, string>,
  origin = 'https://customersfly.com'
) {
  const event = await routeEvent(ROUTE, {
    user: admin,
    params: { slug: rest.slug, campaignId },
    fields
  });
  // The SMS budget is measured against the host the offer link will carry.
  return { ...event, url: new URL(event.url.pathname, origin) };
}

const pageOf = async (rest: Rest, campaignId: string) =>
  load((await eventFor(rest, campaignId)) as unknown as Parameters<typeof load>[0]);

const post = async (
  action: keyof typeof actions,
  rest: Rest,
  campaignId: string,
  fields: Record<string, string> = {},
  origin?: string
) => actions[action]((await eventFor(rest, campaignId, fields, origin)) as unknown as ActionEvent);

const draft = (over: Record<string, string> = {}) => ({
  name: 'Summer special',
  channels: 'email',
  subject: 'A treat for you',
  body: 'Come by this week.',
  smsBody: '',
  templateId: '',
  ...over
});

describe('the composer', () => {
  it('opens a blank draft on email, and 404s on another restaurant’s campaign', async () => {
    const rest = await makeRestaurant();
    const theirs = await makeBroadcast((await makeRestaurant()).id);

    const blank = await pageOf(rest, 'new');
    expect(blank.broadcast).toMatchObject({ id: '', channels: 'email', status: 'draft' });
    expect(blank.previewHtml).toBe('');

    expect((await thrownBy(() => pageOf(rest, theirs.id)))?.status).toBe(404);
  });

  it('prices the text per library offer, codes and all', async () => {
    const rest = await makeRestaurant();
    const plain = await makeTemplate(rest.id);
    const coded = await makeTemplate(rest.id, { promoCode: 'WINGS50' });

    const { smsBudget } = await pageOf(rest, 'new');

    expect(smsBudget.byTemplate[plain.id]).toBeLessThan(smsBudget.withoutOffer);
    expect(smsBudget.byTemplate[coded.id]).toBeLessThan(smsBudget.byTemplate[plain.id]);
    expect(smsBudget.withOfferFloor).toBeLessThanOrEqual(smsBudget.byTemplate[coded.id]);
  });
});

describe('saving a draft', () => {
  it('creates a new one at its own address, then updates it in place', async () => {
    const rest = await makeRestaurant();

    const created = await thrownBy(() => post('save', rest, 'new', draft()));
    expect(created?.status).toBe(303);
    const id = created!.location!.split('/').at(-1)!;
    expect(created?.location).toBe(`/dashboard/${rest.slug}/campaigns/${id}`);

    expect(await post('save', rest, id, draft({ subject: 'Changed' }))).toEqual({ saved: true });
    expect(await findRow(campaign, id)).toMatchObject({ type: 'broadcast', subject: 'Changed' });
  });

  it('reads an unrecognised channel as email: a typo must not start texting a list', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    await post('save', rest, broadcast.id, draft({ channels: 'carrier-pigeon' }));

    expect((await findRow(campaign, broadcast.id)).channels).toBe('email');
  });

  it('asks for what each channel needs, and only that', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    const save = (over: Record<string, string>) => post('save', rest, broadcast.id, draft(over));

    expect(await save({ name: '' })).toMatchObject({ data: { message: /name this campaign/ } });
    expect(await save({ subject: '' })).toMatchObject({ data: { message: /subject line/ } });
    expect(await save({ body: '' })).toMatchObject({
      data: { message: 'Please write the email.' }
    });
    expect(await save({ channels: 'both' })).toMatchObject({
      data: { message: 'Please write the text message.' }
    });
    // A text-only save carries the email draft hidden; it is neither required nor measured.
    expect(
      await save({ channels: 'sms', subject: 'x'.repeat(200), body: '', smsBody: 'Wings tonight.' })
    ).toEqual({ saved: true });
    // And going back to email keeps the text copy.
    await save({ channels: 'email', smsBody: 'Wings tonight.' });
    expect((await findRow(campaign, broadcast.id)).smsBody).toBe('Wings tonight.');
  });

  it('refuses a text that would not fit one message, measured on this host', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    const offer = await makeTemplate(rest.id, { promoCode: 'WINGS50' });
    const save = (smsBody: string, templateId = '', origin?: string) =>
      post('save', rest, broadcast.id, draft({ channels: 'both', smsBody, templateId }), origin);

    expect(await save('x'.repeat(200))).toMatchObject({
      data: { message: /^The text message is \d+ characters too long/ }
    });
    // An offer's link and code come out of the same message.
    expect(await save('x'.repeat(100))).toEqual({ saved: true });
    expect(await save('x'.repeat(100), offer.id)).toMatchObject({ status: 400 });
    // Inside production's budget, outside a preview's longer host.
    expect(await save('x'.repeat(40), offer.id)).toEqual({ saved: true });
    expect(await save('x'.repeat(40), offer.id, PREVIEW_ORIGIN)).toMatchObject({ status: 400 });
  });

  it('will not rewrite a campaign that has been sent', async () => {
    const rest = await makeRestaurant();
    const sent = await makeBroadcast(rest.id, { status: 'sent' });

    expect(await post('save', rest, sent.id, draft())).toMatchObject({
      status: 400,
      data: { message: 'That campaign can no longer be edited.' }
    });
  });
});

describe('sending', () => {
  it('schedules at the restaurant’s reading of the picked time', async () => {
    const rest = await makeRestaurant(); // America/New_York
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);

    expect(await post('start', rest, broadcast.id, { scheduledFor: '2030-08-15T18:00' })).toEqual({
      started: true,
      scheduled: true
    });
    const row = await findRow(campaign, broadcast.id);
    expect(row.status).toBe('scheduled');
    // 6 PM in New York in August is 22:00 UTC, not 18:00.
    expect(row.scheduledFor?.toISOString()).toBe('2030-08-15T22:00:00.000Z');
  });

  it('refuses an unreadable send time, and explains a refused start', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    expect(await post('start', rest, broadcast.id, { scheduledFor: 'tomorrow-ish' })).toMatchObject(
      { status: 400, data: { message: 'Please enter a valid send time.' } }
    );
    expect(await post('start', rest, broadcast.id, { scheduledFor: '' })).toMatchObject({
      status: 400,
      data: { message: /VIP list is empty/ }
    });
  });

  it('stops a live campaign, and never one already sent', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const live = await makeBroadcast(rest.id);
    await post('start', rest, live.id, { scheduledFor: '' });
    const sent = await makeBroadcast(rest.id, { status: 'sent' });

    expect(await post('cancel', rest, live.id)).toEqual({ cancelled: true });
    expect((await findRow(campaign, live.id)).status).toBe('cancelled');
    expect(await post('cancel', rest, sent.id)).toMatchObject({ status: 400 });
  });

  it('deletes a draft and returns to the list, and nothing that has run', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    const sent = await makeBroadcast(rest.id, { status: 'sent' });

    const gone = await thrownBy(() => post('remove', rest, broadcast.id));
    expect(gone).toMatchObject({ status: 303, location: `/dashboard/${rest.slug}/campaigns` });
    const db = await testDb();
    expect((await db.select().from(campaign)).map((c) => c.id)).toEqual([sent.id]);

    expect(await post('remove', rest, sent.id)).toMatchObject({ status: 400 });
  });

  it('sends a test email to one address, and refuses a bad one', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);

    expect(await post('test', rest, broadcast.id, { to: 'nope' })).toMatchObject({ status: 400 });
    expect(await post('test', rest, broadcast.id, { to: 'Owner@Example.test' })).toEqual({
      tested: true,
      to: 'owner@example.test'
    });
    expect(await sentTo()).toEqual(['owner@example.test']);
  });
});
