import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { env, MemoryQueue } from '../../tests/support/cloudflare-workers.ts';
import {
	makeCampaign,
	makeCustomer,
	makeRestaurant,
	makeRun,
	makeTemplate
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { campaign, campaignRun, message, offer } from './db/schema.ts';
import { BATCH_SIZE, driveRun, openRun, sendBatch, stepRun } from './runs.ts';

// A run's batches at their interface: one live run per campaign, each leg sent once however
// often a batch is delivered, and the run closed by the batch that finds nobody owed.

const ORIGIN = 'https://regulars.example';
const later = () => ({ origin: ORIGIN, deadline: Date.now() + 60_000 });

/** A broadcast sending to `guests` guests, with a gift, and its run started after they joined. */
async function sending(guests = 2) {
	const restaurant = await makeRestaurant();
	const gift = await makeTemplate(restaurant, {
		description: 'A free dessert',
		promoCode: 'SWEET'
	});
	const broadcast = await makeCampaign(restaurant, {
		type: 'broadcast',
		subject: 'Spring menu',
		body: 'It is here.',
		templateId: gift.id
	});
	for (let i = 0; i < guests; i++) await makeCustomer(restaurant);
	const run = await makeRun(broadcast);
	return { restaurant, broadcast, run };
}

describe('openRun', () => {
	test('gives two concurrent openers one live run, and a new run once it closes', async ({
		db: _db
	}) => {
		const restaurant = await makeRestaurant();
		const broadcast = await makeCampaign(restaurant, { type: 'broadcast' });

		// Interleaved on PGlite's one connection: both insert, one loses, then reads the winner.
		const [a, b] = await Promise.all([openRun(broadcast.id, 3), openRun(broadcast.id, 3)]);
		expect(a.id).toBe(b.id);
		expect(await db().select().from(campaignRun)).toHaveLength(1);

		await db().update(campaignRun).set({ status: 'done' }).where(eq(campaignRun.id, a.id));
		expect((await openRun(broadcast.id, 3)).id).not.toBe(a.id);
	});
});

describe('sendBatch', () => {
	test('sends each guest once when the same batch is delivered twice at once', async ({
		email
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
			smsBody: 'Spring menu'
		});
		await makeCustomer(restaurant, { smsConsentAt: new Date() });
		const run = await makeRun(broadcast);
		sms.sendSms.mockResolvedValueOnce({ status: 'throttled', error: 'slow down' });

		expect(await sendBatch(run.id, later())).toMatchObject({ status: 'stalled', unsent: 1 });
		expect(await sendBatch(run.id, later())).toMatchObject({ status: 'closed', sent: 1 });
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
			sent: BATCH_SIZE + 1
		});
		expect(email.sendEmail).toHaveBeenCalledTimes(BATCH_SIZE + 1);
	});

	test('queues the first batch, and each batch queues the next while guests remain', async ({
		email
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
});
