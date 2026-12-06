import { eq } from 'drizzle-orm';
import type { Db } from './index.ts';
import {
	campaign,
	campaignRun,
	customer,
	demoLead,
	message,
	offer,
	offerItem,
	offerTemplate,
	partner,
	restaurant,
	restaurantMember,
	reviewCountEntry,
	user
} from './schema.ts';

/**
 * Development data: an admin, an owner and one invented restaurant with about four months of
 * believable history. Values are hashed from the day, never random, so every seed draws the
 * same charts. Runs only on an empty database (no users) and returns whether it wrote.
 *
 * Plain Node can run this (`npm run db:seed`): it imports nothing from SvelteKit.
 * A later wave should add: follow-up messages (reminders, review requests, referral invites),
 * referral rewards, a broadcast run with its ledger, and a few failed sends.
 */
export async function seed(db: Db): Promise<boolean> {
	if ((await db.select({ id: user.id }).from(user).limit(1)).length) return false;

	const adminId = crypto.randomUUID();
	const ownerId = crypto.randomUUID();
	await db.insert(user).values([
		{
			id: adminId,
			name: 'Avery Admin',
			email: 'admin@example.com',
			emailVerified: true,
			role: 'admin'
		},
		{ id: ownerId, name: 'Olive Owner', email: 'owner@example.com', emailVerified: true }
	]);

	const [rest] = await db
		.insert(restaurant)
		.values({
			name: 'Hearth & Barley',
			slug: 'hearth-and-barley',
			timezone: 'America/New_York',
			orderingUrl: 'https://order.example.com/hearth-and-barley',
			orderingPhone: '+12125550142',
			redemption: 'both',
			googleReviewUrl: 'https://search.google.com/local/writereview?placeid=example',
			contactEmail: 'hello@example.com',
			address: '40 Linden Street, Your Town, ST 00000',
			createdAt: daysAgo(DAYS)
		})
		.returning({ id: restaurant.id });
	await db.insert(restaurantMember).values({ userId: ownerId, restaurantId: rest.id });

	const [welcome, birthday, referral] = await db
		.insert(campaign)
		.values([
			{
				restaurantId: rest.id,
				type: 'welcome',
				name: 'Welcome offer',
				channels: 'both',
				status: 'active'
			},
			{
				restaurantId: rest.id,
				type: 'birthday',
				name: 'Birthday offer',
				channels: 'both',
				status: 'active'
			},
			{
				restaurantId: rest.id,
				type: 'referral',
				name: 'Refer a friend',
				channels: 'both',
				status: 'active',
				rewardCap: 5
			}
		])
		.returning({ id: campaign.id });

	const gifts = await db
		.insert(offerTemplate)
		.values([
			{
				restaurantId: rest.id,
				campaignId: welcome.id,
				position: 0,
				name: 'Dessert',
				description: 'A free slice of honey cake',
				promoCode: 'WELCOME'
			},
			{
				restaurantId: rest.id,
				campaignId: welcome.id,
				position: 1,
				name: 'Drink',
				description: 'A house lemonade with your first order',
				promoCode: 'LEMONADE'
			},
			{
				restaurantId: rest.id,
				campaignId: welcome.id,
				position: 2,
				name: 'Starter',
				description: 'Rosemary flatbread on the house',
				promoCode: 'FLATBREAD'
			}
		])
		.returning();
	const [birthdayGift] = await db
		.insert(offerTemplate)
		.values({
			restaurantId: rest.id,
			campaignId: birthday.id,
			name: 'Birthday',
			description: 'A free dessert for your birthday'
		})
		.returning();
	await db.insert(offerTemplate).values([
		{
			restaurantId: rest.id,
			campaignId: referral.id,
			name: 'Referral reward',
			description: '$5 off $15'
		},
		{
			restaurantId: rest.id,
			name: 'Quiet Tuesday',
			description: 'A glass of house wine with any main'
		}
	]);
	await db.insert(campaign).values([
		{
			restaurantId: rest.id,
			type: 'broadcast',
			name: 'Spring menu',
			subject: 'The spring menu is here',
			body: 'Six new dishes, and the pea risotto is back.',
			status: 'draft'
		}
	]);

	const partners = await db
		.insert(partner)
		.values([
			{
				restaurantId: rest.id,
				name: 'Linden Street Barber',
				key: 'linden-barber',
				createdAt: daysAgo(70)
			},
			{
				restaurantId: rest.id,
				name: 'Riverside Climbing Gym',
				key: 'riverside-gym',
				createdAt: daysAgo(70)
			}
		])
		.returning({ id: partner.id });

	const guests: (typeof customer.$inferInsert)[] = [];
	const offers: (typeof offer.$inferInsert)[] = [];
	const items: (typeof offerItem.$inferInsert)[] = [];
	const messages: (typeof message.$inferInsert)[] = [];
	let n = 0;
	for (let ago = DAYS; ago >= 0; ago--) {
		const day = dayString(ago);
		for (let i = 0; i < signupsOn(day, DAYS - ago); i++) {
			n += 1;
			const salt = `${i}:${n}`;
			const joined = instantOn(day, `join:${salt}`);
			const first = FIRST[n % FIRST.length];
			const email = `${first.toLowerCase()}.${n}@example.com`;
			const phone = `+1212555${String(1000 + n).padStart(4, '0')}`;
			const wantsSms = hash(day, `sms:${salt}`) < 0.6;
			const birthdayMonth = hash(day, `bday:${salt}`) < 0.35 ? 1 + (n % 12) : null;
			const source = hash(day, `source:${salt}`);
			const guestId = crypto.randomUUID();
			guests.push({
				id: guestId,
				restaurantId: rest.id,
				name: `${first} ${LAST[(n * 7) % LAST.length]}`,
				email,
				phone,
				birthdayMonth,
				birthdayDay: birthdayMonth ? 1 + (n % 28) : null,
				emailConsentAt: joined,
				smsConsentAt: wantsSms ? joined : null,
				unsubscribeToken: crypto.randomUUID(),
				partnerId: ago <= 70 && source < 0.2 ? partners[source < 0.12 ? 0 : 1].id : null,
				createdAt: joined
			});

			// The welcome offer: about half click within a fortnight, some redeem in store.
			const offerId = crypto.randomUUID();
			const clickAgo = ago - 1 - Math.floor(hash(day, `lag:${salt}`) * 12);
			const clickedAt =
				hash(day, `click:${salt}`) < 0.55 && clickAgo >= 0
					? instantOn(dayString(clickAgo), `use:${salt}`)
					: null;
			const redeemedAt =
				hash(day, `redeem:${salt}`) < 0.15 && clickAgo >= 0
					? instantOn(dayString(clickAgo), `show:${salt}`, 17, 21)
					: null;
			const pick = hash(day, `pick:${salt}`) < 0.6 ? 0 : hash(day, `pick2:${salt}`) < 0.7 ? 1 : 2;
			const itemIds = gifts.map(() => crypto.randomUUID());
			offers.push({
				id: offerId,
				token: crypto.randomUUID(),
				restaurantId: rest.id,
				customerId: guestId,
				campaignId: welcome.id,
				issuedAt: joined,
				clickedAt,
				redeemedAt
			});
			gifts.forEach((gift, position) =>
				items.push({
					id: itemIds[position],
					offerId,
					templateId: gift.id,
					position,
					description: gift.description,
					promoCode: gift.promoCode
				})
			);
			if (clickedAt || redeemedAt) offers.at(-1)!.chosenItemId = itemIds[pick];

			const welcomeSend = {
				restaurantId: rest.id,
				customerId: guestId,
				offerId,
				campaignId: welcome.id,
				kind: 'welcome' as const,
				status: 'sent' as const,
				sentAt: joined,
				createdAt: joined
			};
			messages.push({ ...welcomeSend, channel: 'email', recipient: email });
			if (wantsSms) messages.push({ ...welcomeSend, channel: 'sms', recipient: phone });
		}
	}

	// A guest's offer names its picked item, so items go in before the picks are attached.
	for (const rows of chunks(guests)) await db.insert(customer).values(rows);
	for (const rows of chunks(offers)) {
		await db.insert(offer).values(rows.map((o) => ({ ...o, chosenItemId: null })));
	}
	for (const rows of chunks(items)) await db.insert(offerItem).values(rows);
	for (const o of offers.filter((o) => o.chosenItemId)) {
		await db.update(offer).set({ chosenItemId: o.chosenItemId }).where(eq(offer.id, o.id!));
	}

	// Birthday runs: one done run per day that had birthdays, one guest each.
	const birthdayGuests = guests.filter((g) => g.birthdayMonth).slice(0, 60);
	for (const [index, guest] of birthdayGuests.entries()) {
		const ago = Math.floor(((birthdayGuests.length - index) / birthdayGuests.length) * DAYS);
		const day = dayString(ago);
		const issuedAt = instantOn(day, `birthday:${index}`, 9, 10);
		const [run] = await db
			.insert(campaignRun)
			.values({
				campaignId: birthday.id,
				status: 'done',
				plannedRecipients: 1,
				localDate: day,
				startedAt: issuedAt,
				finishedAt: issuedAt
			})
			.onConflictDoNothing()
			.returning({ id: campaignRun.id });
		if (!run) continue;
		const offerId = crypto.randomUUID();
		await db.insert(offer).values({
			id: offerId,
			token: crypto.randomUUID(),
			restaurantId: rest.id,
			customerId: guest.id!,
			campaignId: birthday.id,
			runId: run.id,
			issuedAt
		});
		await db
			.insert(offerItem)
			.values({ offerId, templateId: birthdayGift.id, description: birthdayGift.description });
		messages.push({
			restaurantId: rest.id,
			customerId: guest.id!,
			offerId,
			campaignId: birthday.id,
			runId: run.id,
			channel: 'email',
			kind: 'birthday',
			recipient: guest.email,
			status: 'sent',
			sentAt: issuedAt,
			createdAt: issuedAt
		});
	}
	for (const rows of chunks(messages)) await db.insert(message).values(rows);

	// Weekly Google review readings, climbing from 87 to 130.
	const readings = [];
	for (let ago = DAYS + 14; ago >= 0; ago -= 7) {
		const progress = 1 - ago / (DAYS + 14);
		readings.push({
			restaurantId: rest.id,
			count: Math.round(87 + progress * 43),
			rating: Math.round((4.3 + progress * 0.4) * 10) / 10,
			createdAt: daysAgo(ago)
		});
	}
	await db.insert(reviewCountEntry).values(readings);

	// Two owners who tried the demo, one whose alert never went out, for the console's leads page.
	await db.insert(demoLead).values([
		{
			name: 'Rosa Delgado',
			email: 'rosa@example.com',
			phone: '+16175550142',
			createdAt: daysAgo(3),
			notifiedAt: daysAgo(3)
		},
		{
			name: 'Sam Okafor',
			email: 'sam@example.com',
			phone: null,
			createdAt: daysAgo(12),
			notifiedAt: null
		}
	]);
	return true;
}

const DAYS = 120;
const DAY_MS = 86_400_000;

const FIRST = [
	'Sofia',
	'Marcus',
	'Priya',
	'Elena',
	'Jonah',
	'Amara',
	'Theo',
	'Nadia',
	'Felix',
	'Iris',
	'Mateo',
	'Hana',
	'Owen',
	'Leila',
	'Ravi',
	'Clara',
	'Diego',
	'Maya',
	'Sam',
	'Zoe'
];
const LAST = [
	'Alvarez',
	'Bennett',
	'Chen',
	'Dubois',
	'Edwards',
	'Fischer',
	'Garcia',
	'Hughes',
	'Ito',
	'Jensen',
	'Kowalski',
	'Lopez',
	'Moreau',
	'Nakamura',
	'Okafor',
	'Patel'
];

/** FNV-1a over a day and a salt, scaled to [0, 1). */
function hash(day: string, salt: string): number {
	let h = 2166136261;
	for (const ch of `${day}:${salt}`) {
		h ^= ch.charCodeAt(0);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0) / 4294967296;
}

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const dayString = (ago: number) => daysAgo(ago).toISOString().slice(0, 10);

/** An instant inside `day` between the given New York hours, never in the future. */
function instantOn(day: string, salt: string, fromHour = 11, toHour = 21): Date {
	const hour = fromHour + Math.floor(hash(day, `${salt}:h`) * (toHour - fromHour));
	const minute = Math.floor(hash(day, `${salt}:m`) * 60);
	const at = Date.parse(`${day}T00:00:00Z`) + (hour + 4) * 3_600_000 + minute * 60_000;
	return new Date(Math.min(at, Date.now() - 60_000));
}

/** Signups for a day: a rising trend, busier at the weekend. */
function signupsOn(day: string, index: number): number {
	const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
	const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;
	return Math.round(hash(day, 'signups') * 4.2 * (0.65 + (0.7 * index) / DAYS) * busy);
}

// Postgres caps one statement at 65535 parameters.
function* chunks<T>(rows: T[], size = 400): Generator<T[]> {
	for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}
