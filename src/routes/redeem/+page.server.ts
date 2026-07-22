import { error, fail } from '@sveltejs/kit';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer, restaurant } from '$lib/server/db/schema';
import type { Actions, PageServerLoad } from './$types';

async function lookupByCode(code: string) {
	const [row] = await db
		.select({ offer, restaurant, customer })
		.from(offer)
		.innerJoin(restaurant, eq(offer.restaurantId, restaurant.id))
		.innerJoin(customer, eq(offer.customerId, customer.id))
		.where(eq(offer.code, code))
		.limit(1);
	return row;
}

function normalizeCode(raw: FormDataEntryValue | string | null): string {
	return (raw?.toString() ?? '').trim().toUpperCase();
}

function offerStatus(row: NonNullable<Awaited<ReturnType<typeof lookupByCode>>>) {
	return row.offer.redeemedAt
		? ('redeemed' as const)
		: row.offer.expiresAt <= new Date()
			? ('expired' as const)
			: ('valid' as const);
}

// TODO Phase 2: real restaurants require a staff session gate here. Phase 1
// only has the demo restaurant, whose redemption page is deliberately open.
function assertDemo(row: NonNullable<Awaited<ReturnType<typeof lookupByCode>>>) {
	if (!row.restaurant.isDemo) {
		error(403, 'Redemption for this restaurant requires a staff login.');
	}
}

export const load: PageServerLoad = async ({ url }) => {
	const code = normalizeCode(url.searchParams.get('code'));
	if (!code) return { code: '', lookup: null };

	const row = await lookupByCode(code);
	if (!row) return { code, lookup: { status: 'not-found' as const } };
	assertDemo(row);

	return {
		code,
		lookup: {
			status: offerStatus(row),
			firstName: row.customer.firstName,
			description: row.offer.description,
			restaurantName: row.restaurant.name,
			expiresAt: row.offer.expiresAt,
			redeemedAt: row.offer.redeemedAt,
			checkAmountCents: row.offer.checkAmountCents
		}
	};
};

export const actions: Actions = {
	redeem: async ({ request }) => {
		const formData = await request.formData();
		const code = normalizeCode(formData.get('code'));
		if (!code) return fail(400, { message: 'Missing offer code.' });

		const row = await lookupByCode(code);
		if (!row) return fail(404, { message: 'That code was not found.' });
		assertDemo(row);

		// One-time redemption enforced at the database level: a conditional
		// UPDATE that only lands if the offer is still unredeemed and unexpired
		// (neon-http has no interactive transactions — this is the atomic path).
		const updated = await db
			.update(offer)
			.set({ redeemedAt: new Date() })
			.where(and(eq(offer.id, row.offer.id), isNull(offer.redeemedAt), gt(offer.expiresAt, new Date())))
			.returning({ id: offer.id });

		if (updated.length === 0) {
			return fail(409, {
				message: row.offer.redeemedAt
					? 'This offer was already redeemed.'
					: 'This offer has expired.'
			});
		}
		return { redeemed: true as const };
	},

	recordCheck: async ({ request }) => {
		const formData = await request.formData();
		const code = normalizeCode(formData.get('code'));
		const amountRaw = (formData.get('amount')?.toString() ?? '').trim();

		const amount = Number.parseFloat(amountRaw);
		if (!Number.isFinite(amount) || amount <= 0 || amount >= 100_000) {
			return fail(400, { redeemed: true as const, message: 'Please enter a valid amount.' });
		}

		const row = await lookupByCode(code);
		if (!row) return fail(404, { message: 'That code was not found.' });
		assertDemo(row);
		if (!row.offer.redeemedAt) {
			return fail(409, { message: 'Confirm the redemption before recording a check amount.' });
		}

		await db
			.update(offer)
			.set({ checkAmountCents: Math.round(amount * 100) })
			.where(eq(offer.id, row.offer.id));
		return { redeemed: true as const, checkSaved: true as const };
	}
};
