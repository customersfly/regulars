import { eq, sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { TEXT_LIMIT } from '#lib/sms.js';
import { env, MemoryQueue } from '../../tests/support/cloudflare-workers.ts';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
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
import { campaign, campaignRun, customer, offerTemplate, type Restaurant } from './db/schema.ts';
import { SMS_DAILY_CAP } from './delivery.ts';
import { STALLED_DELAY_SECONDS, stepRun } from './runs.ts';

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

  test('leaves out guests reachable only on a channel with no provider', async ({ email, sms }) => {
    sms.isSmsConfigured.mockReturnValue(false);
    const r = await makeRestaurant();
    const mailed = await makeCustomer(r, { smsConsentAt: new Date() });
    await makeCustomer(r, { smsConsentAt: new Date(), emailOptedOutAt: new Date() });
    const both = { channels: 'both', smsBody: 'Spring menu' };
    const [id, second] = [await draft(r, both), await draft(r, both)];

    expect(await audienceSize(r.id, 'both')).toBe(1);
    expect(await sendNow(r, id, inTime())).toMatchObject({ progress: { sent: 1 } });
    const [run] = await db().select().from(campaignRun).where(eq(campaignRun.campaignId, id));
    expect(run.plannedRecipients).toBe(1);

    await db()
      .update(customer)
      .set({ emailOptedOutAt: new Date() })
      .where(eq(customer.id, mailed.id));
    expect(await sendNow(r, second, inTime())).toMatchObject({ reason: 'no-recipients' });
    expect(await statusOf(second)).toBe('draft');
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('goes by email alone to a guest at their text limit, and never counts them for a text', async ({
    email,
    sms,
  }) => {
    const r = await makeRestaurant();
    const full = await makeCustomer(r, { smsConsentAt: new Date() });
    await makeCustomer(r, { smsConsentAt: new Date() });
    const earlier = await makeCampaign(r);
    for (let i = 0; i < TEXT_LIMIT.texts; i++) await makeMessage(full, earlier, { channel: 'sms' });
    const id = await draft(r, { channels: 'both', smsBody: 'Spring menu' });

    expect(await audienceSize(r.id, 'sms')).toBe(1);
    expect(await audienceSize(r.id, 'both')).toBe(2);
    expect(await sendNow(r, id, inTime())).toMatchObject({
      progress: { status: 'closed', sent: 3, skipped: 0 },
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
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

test('refuses a text no phone would show a word of, and keeps mixed copy', async ({ db: _db }) => {
  const r = await makeRestaurant();
  const save = (smsBody: string) =>
    saveBroadcast(r, { ...INPUT, channels: 'sms', smsBody }, ORIGIN);
  for (const body of ['今晚鸡翅半价', 'Сегодня скидка!']) {
    expect(await save(body)).toEqual({
      problems: [['smsBody', expect.stringContaining('Latin letters')]],
    });
  }
  expect(await save('Tonight 半价 wings')).toHaveProperty('id');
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

  test.for([
    ['ready to send', 1],
    ['with nobody to send to', 0],
  ] as const)(
    'leaves a due schedule %s alone when it is moved later while the job runs',
    async ([, guests], { email }) => {
      const r = await makeRestaurant();
      const guest = await makeCustomer(r);
      const id = await draft(r);
      await scheduleBroadcast(r, id, '2099-01-01T10:00');
      if (guests === 0) await db().delete(customer).where(eq(customer.id, guest.id));
      const tomorrow = new Date('2099-01-02T10:00:00Z');
      // The job reads this in its checks: after it selected the schedule, before it starts it.
      let moved: Promise<unknown> | undefined;
      email.isEmailConfigured.mockImplementation(() => {
        moved ??= db()
          .update(campaign)
          .set({ scheduledFor: tomorrow })
          .where(eq(campaign.id, id))
          .execute();
        return true;
      });

      expect(await startDueBroadcasts(due())).toMatchObject({ started: 0, refused: 0 });
      await moved;

      const [kept] = await db().select().from(campaign).where(eq(campaign.id, id));
      expect(kept).toMatchObject({ status: 'scheduled', scheduledFor: tomorrow });
      expect(email.sendEmail).not.toHaveBeenCalled();
    },
  );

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

describe('a queued run held up', () => {
  test.for([
    ['by the day’s text cap', 'cap'],
    ['by a missing provider', 'provider'],
  ] as const)(
    '%s keeps one retry waiting however often the hourly job finds it, and sends once it can',
    async ([, cause], { sms }) => {
      const queue = (env.SENDS = new MemoryQueue());
      const retries = () => queue.sent.filter((m) => m.delaySeconds === STALLED_DELAY_SECONDS);
      const r = await makeRestaurant();
      await makeCustomer(r, { smsConsentAt: new Date() });
      const id = await draft(r, { channels: 'sms', smsBody: 'Spring menu' });
      await sendNow(r, id, inTime());
      const { runId } = queue.sent[0].body;
      if (cause === 'provider') sms.isSmsConfigured.mockReturnValue(false);
      else {
        await db().execute(
          sql`insert into rate_limit (key, window_start, count)
            values (${`sms:day:${r.id}`}, now(), ${SMS_DAILY_CAP.restaurant})`,
        );
      }

      expect(await stepRun(runId, ORIGIN)).toMatchObject({ status: 'stalled' });
      expect(retries()).toHaveLength(1);
      for (let hour = 1; hour <= 3; hour++) {
        const now = new Date(Date.now() + hour * 3_600_000);
        expect(await startDueBroadcasts({ now, ...inTime() })).toMatchObject({ queued: 1 });
        expect(await stepRun(runId, ORIGIN)).toMatchObject({ status: 'stalled' });
      }
      expect(retries()).toHaveLength(1);

      // The waiting retry's turn: it queues the next one.
      await db().execute(
        sql`update rate_limit set window_start = window_start - make_interval(secs => ${STALLED_DELAY_SECONDS})
          where key like 'run-retry:%'`,
      );
      expect(await stepRun(runId, ORIGIN)).toMatchObject({ status: 'stalled' });
      expect(retries()).toHaveLength(2);
      expect(await statusOf(id)).toBe('sending');

      await db().execute(sql`delete from rate_limit`);
      sms.isSmsConfigured.mockReturnValue(true);
      expect(await stepRun(runId, ORIGIN)).toMatchObject({ status: 'closed', sent: 1 });
    },
  );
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
