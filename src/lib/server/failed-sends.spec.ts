import { eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { getSends } from '../../routes/(site)/admin/restaurants/[id]/sends/sends.remote.ts';
import { asRequest } from '../../tests/support/request.ts';
import {
	makeCampaign,
	makeCustomer,
	makeMember,
	makeMessage,
	makeOffer,
	makeOfferItems,
	makeRestaurant
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { message } from './db/schema.ts';
import { failedSendCounts, sendAgainReport } from './failed-sends.ts';

const ORIGIN = 'https://regulars.example';

/** A restaurant with one guest whose reminder failed. */
async function failedReminder(error = 'bounced: Permanent/General') {
	const restaurant = await makeRestaurant();
	const welcome = await makeCampaign(restaurant);
	const guest = await makeCustomer(restaurant);
	const issued = await makeOffer(guest, welcome);
	await makeOfferItems(issued, [{ description: 'A free dessert' }]);
	const failed = await makeMessage(guest, welcome, {
		offerId: issued.id,
		kind: 'reminder',
		status: 'failed',
		error
	});
	return { restaurant, guest, failed };
}

const statusOf = async (id: string) =>
	(await db().select({ status: message.status }).from(message).where(eq(message.id, id)))[0].status;

test('lists only that restaurant’s failures, in plain words, to an admin and never an owner', async ({
	admin,
	owner
}) => {
	const here = await failedReminder();
	const elsewhere = await failedReminder();
	await makeMessage(here.guest, { id: here.failed.campaignId }, { kind: 'welcome' }); // sent
	await makeMember(owner, here.restaurant);
	const read = (user: typeof admin) =>
		asRequest({ user, isRemoteRequest: true }, () => getSends({ id: here.restaurant.id }));

	const { sends } = await read(admin);
	expect(sends.total).toBe(1);
	expect(sends.rows).toMatchObject([
		{ id: here.failed.id, reason: 'The address does not exist or refuses mail (a hard bounce).' }
	]);
	await expect(read(owner)).rejects.toMatchObject({ status: 403 });
	expect(await failedSendCounts()).toEqual(
		new Map([
			[here.restaurant.id, 1],
			[elsewhere.restaurant.id, 1]
		])
	);
});

test('"Send again" that goes out leaves the list', async ({ email }) => {
	const s = await failedReminder();
	expect(await sendAgainReport(s.restaurant.id, s.failed.id, ORIGIN)).toMatchObject({
		result: 'sent'
	});
	expect(email.sendEmail).toHaveBeenCalledTimes(1);
	expect(await statusOf(s.failed.id)).toBe('sent');
});

test('"Send again" that fails again stays listed with the new reason', async ({ email }) => {
	const s = await failedReminder();
	email.sendEmail.mockResolvedValueOnce({ status: 'failed', error: 'Request timed out' });
	expect(await sendAgainReport(s.restaurant.id, s.failed.id, ORIGIN)).toEqual({
		result: 'failed',
		message: 'It failed again. The provider did not answer in time. It may have gone out.'
	});
	expect(await statusOf(s.failed.id)).toBe('failed');
});

test('"Send again" for a guest no longer owed it settles the row and sends nothing', async ({
	email
}) => {
	const s = await failedReminder();
	await db().execute(sql`update offer set clicked_at = now()`);
	expect(await sendAgainReport(s.restaurant.id, s.failed.id, ORIGIN)).toMatchObject({
		result: 'gone'
	});
	expect(email.sendEmail).not.toHaveBeenCalled();
	expect(await statusOf(s.failed.id)).toBe('skipped');
});

test('"Send again" from another restaurant finds nothing and changes nothing', async ({
	email
}) => {
	const s = await failedReminder();
	const other = await makeRestaurant();
	expect(await sendAgainReport(other.id, s.failed.id, ORIGIN)).toMatchObject({ result: 'failed' });
	expect(email.sendEmail).not.toHaveBeenCalled();
	expect(await statusOf(s.failed.id)).toBe('failed');
});
