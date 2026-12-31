import { eq, sql } from 'drizzle-orm';
import { describe, expect, vi } from 'vitest';
import { DAY_MS } from '#lib/wall-clock.js';
import { env, MemoryQueue } from '../../tests/support/cloudflare-workers.ts';
import { setEnv } from '../../tests/support/env.ts';
import {
  makeCampaign,
  makeCustomer,
  makeRestaurant,
  makeRun,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { campaign, campaignRun, message, offer } from './db/schema.ts';
import { SMS_DAILY_CAP } from './delivery.ts';
import {
  BATCH_SIZE,
  driveRun,
  resumeRuns,
  owedCount,
  sendBatch,
  STALLED_DELAY_SECONDS,
  stepRun,
} from './runs.ts';

// A run's batches at their interface: each leg sent once however often a batch is delivered,
// and the run closed by the batch that finds nobody owed.

const ORIGIN = 'https://regulars.example';
const later = () => ({ origin: ORIGIN, deadline: Date.now() + 60_000 });

/** A broadcast sending to `guests` guests, with a gift, and its run started after they joined. */
async function sending(guests = 2) {
  const restaurant = await makeRestaurant();
  const gift = await makeTemplate(restaurant, {
    description: 'A free dessert',
    promoCode: 'SWEET',
  });
  const broadcast = await makeCampaign(restaurant, {
    type: 'broadcast',
    subject: 'Spring menu',
    body: 'It is here.',
    templateId: gift.id,
  });
  for (let i = 0; i < guests; i++) await makeCustomer(restaurant);
  const run = await makeRun(broadcast);
  return { restaurant, broadcast, run };
}

describe('sendBatch', () => {
  test('sends each guest once when the same batch is delivered twice at once', async ({
    email,
  }) => {
    const { run } = await sending(3);

    await Promise.all([sendBatch(run.id, later()), sendBatch(run.id, later())]);

    expect(email.sendEmail).toHaveBeenCalledTimes(3);
    expect(await db().select().from(message)).toHaveLength(3);
    expect(await db().select().from(offer)).toHaveLength(3);
  });

  test('closes the run and marks the broadcast sent once nobody is left', async ({ email }) => {
    const { run, broadcast } = await sending(2);

    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'closed', sent: 2 });

    const [closed] = await db().select().from(campaignRun).where(eq(campaignRun.id, run.id));
    const [sent] = await db().select().from(campaign).where(eq(campaign.id, broadcast.id));
    expect(closed.status).toBe('done');
    expect(sent.status).toBe('sent');
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  test('keeps a run open while texts are owed and a throttle sent nothing', async ({ sms }) => {
    const restaurant = await makeRestaurant();
    const broadcast = await makeCampaign(restaurant, {
      type: 'broadcast',
      channels: 'sms',
      smsBody: 'Spring menu',
    });
    await makeCustomer(restaurant, { smsConsentAt: new Date() });
    const run = await makeRun(broadcast);
    sms.sendSms.mockResolvedValueOnce({ status: 'throttled', error: 'slow down' });

    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'stalled', unsent: 1 });
    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'closed', sent: 1 });
  });

  test('keeps mailing the guests behind texts the day’s cap refused', async ({ email, sms }) => {
    const r = await makeRestaurant();
    const gift = await makeTemplate(r, { description: 'A free dessert' });
    const broadcast = await makeCampaign(r, {
      type: 'broadcast',
      channels: 'both',
      subject: 'Spring menu',
      body: 'It is here.',
      smsBody: 'Spring menu',
      templateId: gift.id,
    });
    for (let i = 0; i < 45; i++) await makeCustomer(r, { smsConsentAt: new Date() });
    // Owed only a text, at the back of the list.
    for (let i = 0; i < 3; i++) {
      await makeCustomer(r, { smsConsentAt: new Date(), emailOptedOutAt: new Date() });
    }
    const run = await makeRun(broadcast);
    const left = 5;
    await db().execute(
      sql`insert into rate_limit (key, window_start, count)
        values (${`sms:day:${r.id}`}, now(), ${SMS_DAILY_CAP.restaurant - left})`,
    );

    // One batch per call, as the queue delivers them.
    const statuses: string[] = [];
    for (let status = 'more'; status === 'more' && statuses.length < 10;) {
      status = (await sendBatch(run.id, later())).status;
      statuses.push(status);
    }

    expect(statuses.at(-1)).toBe('stalled');
    expect(email.sendEmail).toHaveBeenCalledTimes(45);
    expect(sms.sendSms).toHaveBeenCalledTimes(left);
    // Nobody owed only a text was issued a gift they were never sent.
    expect(await db().select().from(offer)).toHaveLength(45);
  });

  test('keeps a run open while its only provider is gone, and finishes once it is back', async ({
    email,
  }) => {
    const { run, broadcast } = await sending(BATCH_SIZE + 5);
    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'more', sent: BATCH_SIZE });
    email.isEmailConfigured.mockReturnValue(false);

    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'stalled', sent: 0 });
    const [held] = await db().select().from(campaign).where(eq(campaign.id, broadcast.id));
    expect(held.status).toBe('sending');
    expect(await owedCount(run.id), 'the page still counts them').toBe(5);

    email.isEmailConfigured.mockReturnValue(true);
    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'closed', sent: 5 });
  });

  test('sends nothing once the campaign is stopped', async ({ email }) => {
    const { run, broadcast } = await sending(1);
    await db().update(campaign).set({ status: 'cancelled' }).where(eq(campaign.id, broadcast.id));

    expect(await sendBatch(run.id, later())).toMatchObject({ status: 'stopped', sent: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('driving a run', () => {
  test('sends batch after batch inline when no queue is bound', async ({ email }) => {
    const { run } = await sending(BATCH_SIZE + 1);

    expect(await driveRun(run.id, later())).toMatchObject({
      status: 'closed',
      sent: BATCH_SIZE + 1,
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(BATCH_SIZE + 1);
  });

  test('queues the first batch, and each batch queues the next while guests remain', async ({
    email,
  }) => {
    const queue = (env.SENDS = new MemoryQueue());
    const { run } = await sending(BATCH_SIZE + 1);

    expect(await driveRun(run.id, later())).toMatchObject({ status: 'queued', sent: 0 });
    expect(queue.sent).toEqual([{ body: { runId: run.id }, delaySeconds: 0 }]);
    expect(email.sendEmail).not.toHaveBeenCalled();

    expect(await stepRun(run.id, ORIGIN)).toMatchObject({ status: 'more', sent: BATCH_SIZE });
    expect(await stepRun(run.id, ORIGIN)).toMatchObject({ status: 'closed', sent: 1 });
    expect(queue.sent.map((m) => m.body.runId)).toEqual([run.id, run.id]);
  });

  test('sends inline when the queue refuses the first batch, and queues what is left', async ({
    email,
  }) => {
    const queue = (env.SENDS = new MemoryQueue());
    const send = vi.spyOn(queue, 'send').mockRejectedValueOnce(new Error('queue unavailable'));
    const { run } = await sending(BATCH_SIZE + 1);

    expect(await driveRun(run.id, { ...later(), budget: { left: BATCH_SIZE } })).toMatchObject({
      status: 'queued',
      sent: BATCH_SIZE,
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(BATCH_SIZE);
    expect(send).toHaveBeenCalledTimes(2);

    expect(await stepRun(run.id, ORIGIN)).toMatchObject({ status: 'closed', sent: 1 });
  });

  test('sends inline while the jobs Worker could not take a queued batch', async ({ email }) => {
    const queue = (env.SENDS = new MemoryQueue());
    setEnv({ JOBS_SECRET: '' });
    const { run } = await sending(2);

    expect(await driveRun(run.id, later())).toMatchObject({ status: 'closed', sent: 2 });
    expect(queue.sent).toEqual([]);
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  test('queues a stalled run again later, until it has sent nothing for a day', async ({ sms }) => {
    const queue = (env.SENDS = new MemoryQueue());
    const r = await makeRestaurant();
    const broadcast = await makeCampaign(r, {
      type: 'broadcast',
      channels: 'sms',
      smsBody: 'Spring menu',
    });
    await makeCustomer(r, {
      smsConsentAt: new Date(),
      createdAt: new Date(Date.now() - 3 * DAY_MS),
    });
    const run = await makeRun(broadcast);
    sms.sendSms.mockResolvedValue({ status: 'throttled', error: 'slow down' });

    expect(await stepRun(run.id, ORIGIN)).toMatchObject({ status: 'stalled' });
    expect(queue.sent).toEqual([{ body: { runId: run.id }, delaySeconds: STALLED_DELAY_SECONDS }]);

    await db()
      .update(campaignRun)
      .set({ startedAt: new Date(Date.now() - 2 * DAY_MS) })
      .where(eq(campaignRun.id, run.id));
    // The queued retry's turn has come, so only the day without a send can stop the next.
    await db().execute(sql`delete from rate_limit`);
    expect(await stepRun(run.id, ORIGIN)).toMatchObject({ status: 'stalled' });
    expect(queue.sent).toHaveLength(1);
  });

  test('drives a restaurant’s sending broadcasts again when it is resumed', async ({ email }) => {
    const { restaurant, run } = await sending(2);
    await db().execute(sql`update restaurant set paused_at = now()`);
    expect(await stepRun(run.id, ORIGIN)).toMatchObject({ status: 'stopped', sent: 0 });

    await db().execute(sql`update restaurant set paused_at = null`);
    await resumeRuns(restaurant.id, later());
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });
});
