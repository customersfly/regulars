import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import {
  audienceSize,
  cancelBroadcast,
  saveBroadcast,
  scheduleBroadcast,
  sendNow,
  SENDS_PER_DAY,
  startDueBroadcasts,
  type BroadcastInput,
} from './broadcasts.ts';
import { db } from './db/index.ts';
import { campaign, campaignRun, offerTemplate, type Restaurant } from './db/schema.ts';

// One-off campaigns through their plain functions: who is in the audience, starting now or
// later, stopping, and what may still change once one has started.

const ORIGIN = 'https://regulars.example';
const INPUT: BroadcastInput = {
  name: 'Spring menu',
  channels: 'email',
  subject: 'The spring menu is here',
  body: 'Come and try it.',
  smsBody: '',
  templateId: '',
};
const inTime = () => ({ origin: ORIGIN, deadline: Date.now() + 60_000 });
/** The hourly run just after a schedule for 10:00 on 2099-01-01. */
const due = () => ({ now: new Date('2099-01-01T10:30:00Z'), ...inTime() });

async function draft(r: Restaurant, input: Partial<BroadcastInput> = {}) {
  const saved = await saveBroadcast(r, { ...INPUT, ...input }, ORIGIN);
  if (!('id' in saved)) throw new Error(JSON.stringify(saved.problems));
  return saved.id;
}

const statusOf = async (id: string) =>
  (await db().select().from(campaign).where(eq(campaign.id, id)))[0].status;

describe('the audience', () => {
  test('counts guests reachable on a channel the broadcast uses', async ({ db: _db }) => {
    const r = await makeRestaurant();
    await makeCustomer(r);
    await makeCustomer(r, { emailOptedOutAt: new Date() });
    await makeCustomer(r, { emailOptedOutAt: new Date(), smsConsentAt: new Date() });
    await makeCustomer(r, { smsConsentAt: new Date(), smsOptedOutAt: new Date() });
    await makeCustomer(await makeRestaurant(), { smsConsentAt: new Date() });

    expect(await audienceSize(r.id, 'email')).toBe(2);
    expect(await audienceSize(r.id, 'sms')).toBe(1);
    expect(await audienceSize(r.id, 'both')).toBe(3);
  });

  test('freezes at the start: a guest who joins later is not sent it', async ({ email }) => {
    const queued = await makeRestaurant();
    await makeCustomer(queued);
    const id = await draft(queued);
    // Started now, sent by the hourly job an hour on, after someone else joined.
    const started = await sendNow(queued, id, { origin: ORIGIN, deadline: Date.now() });
    expect(started).toMatchObject({ status: 'started' });
    const [run] = await db().select().from(campaignRun).where(eq(campaignRun.campaignId, id));
    expect(run.plannedRecipients).toBe(1);
    await makeCustomer(queued);

    await startDueBroadcasts({ now: new Date(Date.now() + 3_600_000), ...inTime() });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await statusOf(id)).toBe('sent');
  });
});

describe('starting', () => {
  test('sends now to everyone and closes, and a second start is refused', async ({ email }) => {
    const r = await makeRestaurant();
    await makeCustomer(r);
    await makeCustomer(r);
    await makeCustomer(await makeRestaurant());
    const id = await draft(r);

    expect(await sendNow(r, id, inTime())).toMatchObject({
      status: 'started',
      progress: { status: 'closed', sent: 2 },
    });
    expect(await sendNow(r, id, inTime())).toEqual({ status: 'refused', reason: 'not-startable' });
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  test('refuses an empty list, a paused or demo restaurant, and the eleventh start of the day', async ({
    db: _db,
  }) => {
    const empty = await makeRestaurant();
    expect(await sendNow(empty, await draft(empty), inTime())).toMatchObject({
      reason: 'no-recipients',
    });
    const paused = await makeRestaurant({ pausedAt: new Date() });
    await makeCustomer(paused);
    expect(await sendNow(paused, await draft(paused), inTime())).toMatchObject({
      reason: 'paused',
    });
    const demo = await makeRestaurant({ isDemo: true });
    await makeCustomer(demo);
    expect(await sendNow(demo, await draft(demo), inTime())).toMatchObject({ reason: 'demo' });

    const busy = await makeRestaurant();
    await makeCustomer(busy);
    for (let i = 0; i < SENDS_PER_DAY; i++) {
      expect(await scheduleBroadcast(busy, await draft(busy), '2099-01-01T10:00')).toMatchObject({
        status: 'scheduled',
      });
    }
    expect(await sendNow(busy, await draft(busy), inTime())).toMatchObject({
      reason: 'rate-limited',
    });
  });

  test('schedules on the restaurant’s clock, never in the past, and moving it is free', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant({ timezone: 'America/New_York' });
    await makeCustomer(r);
    const id = await draft(r);

    expect(await scheduleBroadcast(r, id, '2020-01-01T10:00')).toMatchObject({
      reason: 'past-schedule',
    });
    expect(await scheduleBroadcast(r, id, 'soon')).toMatchObject({ reason: 'invalid-time' });
    expect(await scheduleBroadcast(r, id, '2099-07-04T10:00')).toEqual({
      status: 'scheduled',
      scheduledFor: new Date('2099-07-04T14:00:00Z'),
    });
    // With the first schedule charged, a charge per move would spend the day in this loop.
    for (let i = 0; i < SENDS_PER_DAY; i++) {
      expect(await scheduleBroadcast(r, id, '2099-07-05T10:00')).toMatchObject({
        status: 'scheduled',
      });
    }
  });

  test('starts a due schedule once, however often the hourly job runs', async ({ email }) => {
    const r = await makeRestaurant();
    await makeCustomer(r);
    const id = await draft(r);
    await scheduleBroadcast(r, id, '2099-01-01T10:00');

    const [first, second] = await Promise.all([
      startDueBroadcasts(due()),
      startDueBroadcasts(due()),
    ]);
    expect(first.started + second.started).toBe(1);
    expect(await db().select().from(campaignRun)).toHaveLength(1);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await statusOf(id)).toBe('sent');
  });

  test('sends a due schedule back to draft when its gift was retired or nothing can send it', async ({
    email,
    sms,
  }) => {
    const r = await makeRestaurant();
    await makeCustomer(r, { smsConsentAt: new Date() });
    const gift = await makeTemplate(r, { description: 'A free dessert' });
    const retired = await draft(r, { templateId: gift.id });
    const texts = await draft(r, { channels: 'sms', smsBody: 'Spring menu' });
    for (const id of [retired, texts]) await scheduleBroadcast(r, id, '2099-01-01T10:00');
    await db()
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.id, gift.id));
    sms.isSmsConfigured.mockReturnValue(false);

    expect(await startDueBroadcasts(due())).toMatchObject({ started: 0, refused: 2 });
    expect(await startDueBroadcasts(due())).toMatchObject({ refused: 0 });
    expect([await statusOf(retired), await statusOf(texts)]).toEqual(['draft', 'draft']);
    expect(await db().select().from(campaignRun)).toEqual([]);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('after the start', () => {
  test('cancels a schedule and a sending run together, but not a sent one', async ({ db: _db }) => {
    const r = await makeRestaurant();
    await makeCustomer(r);
    const scheduled = await draft(r);
    await scheduleBroadcast(r, scheduled, '2099-01-01T10:00');
    expect(await cancelBroadcast(r.id, scheduled)).toBe(true);
    expect(await statusOf(scheduled)).toBe('cancelled');

    const sending = await makeCampaign(r, { type: 'broadcast' });
    await db().insert(campaignRun).values({ campaignId: sending.id });
    expect(await cancelBroadcast(r.id, sending.id)).toBe(true);
    expect((await db().select().from(campaignRun))[0].status).toBe('cancelled');

    const sent = await makeCampaign(r, { type: 'broadcast', status: 'sent' });
    expect(await cancelBroadcast(r.id, sent.id)).toBe(false);
  });

  test('edits a draft or a schedule, never a broadcast that has started', async ({ db: _db }) => {
    const r = await makeRestaurant();
    await makeCustomer(r);
    const id = await draft(r);
    const save = (subject: string) => saveBroadcast(r, { ...INPUT, subject }, ORIGIN, id);
    expect(await save('New subject')).toEqual({ id });
    await scheduleBroadcast(r, id, '2099-01-01T10:00');
    expect(await statusOf(id)).toBe('scheduled');
    expect(await save('Newer subject')).toEqual({ id });

    await sendNow(r, id, inTime());
    expect(await saveBroadcast(r, INPUT, ORIGIN, id)).toEqual({
      problems: [['form', 'This campaign has started, so it can no longer be edited.']],
    });
  });

  test('carries a library gift, and refuses another restaurant’s or an automation’s', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    const other = await makeRestaurant();
    const welcome = await makeCampaign(r);
    const own = await makeTemplate(r);
    const theirs = await makeTemplate(other);
    const automation = await makeTemplate(r, { campaignId: welcome.id });

    expect(await saveBroadcast(r, { ...INPUT, templateId: own.id }, ORIGIN)).toHaveProperty('id');
    for (const templateId of [theirs.id, automation.id]) {
      expect(await saveBroadcast(r, { ...INPUT, templateId }, ORIGIN)).toEqual({
        problems: [['templateId', 'Choose a gift from your list.']],
      });
    }
  });
});
