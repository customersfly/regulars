import { error, fail } from '@sveltejs/kit';
import { desc, eq, and } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { customer, demoLead, offer, restaurant } from '$lib/server/db/schema';
import { generateOfferCode, generateOfferToken } from '$lib/server/codes';
import {
	DEMO_OFFER_COOKIE,
	DEMO_SLUG,
	ensureDemoRestaurant,
	purgeDemoData,
	type Restaurant
} from '$lib/server/demo';
import { sendEmail } from '$lib/server/email/resend';
import { leadNotificationEmail } from '$lib/server/email/templates/lead-notification';
import { welcomeOfferEmail } from '$lib/server/email/templates/welcome-offer';
import { consumeRateLimit } from '$lib/server/rate-limit';
import type { Actions, PageServerLoad } from './$types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY_MS = 86_400_000;

async function findRestaurant(slug: string): Promise<Restaurant | undefined> {
	const [found] = await db.select().from(restaurant).where(eq(restaurant.slug, slug)).limit(1);
	if (found) return found;
	// Self-heals on a fresh database
	if (slug === DEMO_SLUG) return ensureDemoRestaurant();
	return undefined;
}

function isUniqueViolation(e: unknown): boolean {
	const candidates = [e, (e as { cause?: unknown })?.cause];
	return candidates.some(
		(c) => (c as { code?: string })?.code === '23505' || /duplicate key/i.test(String(c))
	);
}

export const load: PageServerLoad = async ({ params }) => {
	const found = await findRestaurant(params.slug);
	if (!found) error(404, 'Restaurant not found');
	return {
		restaurant: {
			name: found.name,
			slug: found.slug,
			offerDescription: found.offerDescription,
			isDemo: found.isDemo
		}
	};
};

export const actions: Actions = {
	default: async (event) => {
		const rest = await findRestaurant(event.params.slug);
		if (!rest) error(404, 'Restaurant not found');

		const formData = await event.request.formData();
		const firstName = (formData.get('firstName')?.toString() ?? '').trim();
		const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
		const phone = (formData.get('phone')?.toString() ?? '').trim();
		const monthRaw = formData.get('birthdayMonth')?.toString() ?? '';
		const dayRaw = formData.get('birthdayDay')?.toString() ?? '';
		const consent = formData.get('consent') === 'on';
		const lead = formData.get('lead') === 'on';

		const values = { firstName, email, phone, birthdayMonth: monthRaw, birthdayDay: dayRaw, lead };

		if (!firstName) return fail(400, { values, message: 'Please enter your first name.' });
		if (!EMAIL_RE.test(email)) {
			return fail(400, { values, message: 'Please enter a valid email address.' });
		}
		const birthdayMonth = monthRaw ? Number(monthRaw) : null;
		const birthdayDay = dayRaw ? Number(dayRaw) : null;
		if (
			(birthdayMonth === null) !== (birthdayDay === null) ||
			(birthdayMonth !== null && (birthdayMonth < 1 || birthdayMonth > 12)) ||
			(birthdayDay !== null && (birthdayDay < 1 || birthdayDay > 31))
		) {
			return fail(400, { values, message: 'Please pick both a birthday month and day, or leave both empty.' });
		}
		if (!consent) {
			return fail(400, { values, message: 'Please tick the box so we can send you your gift.' });
		}

		if (rest.isDemo) await purgeDemoData();

		const [existing] = await db
			.select()
			.from(customer)
			.where(and(eq(customer.restaurantId, rest.id), eq(customer.email, email)))
			.limit(1);

		let latestOffer;
		if (existing) {
			[latestOffer] = await db
				.select()
				.from(offer)
				.where(eq(offer.customerId, existing.id))
				.orderBy(desc(offer.issuedAt))
				.limit(1);
		}
		const existingActive = latestOffer && !latestOffer.redeemedAt && latestOffer.expiresAt > new Date();

		// Existing customer whose offer was already redeemed or expired: update
		// their details, but no new offer and no email (functional spec §1)
		if (existing && latestOffer && !existingActive) {
			await db
				.update(customer)
				.set({
					firstName,
					phone: phone || existing.phone,
					birthdayMonth: birthdayMonth ?? existing.birthdayMonth,
					birthdayDay: birthdayDay ?? existing.birthdayDay
				})
				.where(eq(customer.id, existing.id));
			return { status: 'already' as const };
		}

		// Every remaining path sends an email — apply the demo send limits first
		// so the Resend quota is protected (functional spec §8)
		if (rest.isDemo) {
			const allowed =
				(await consumeRateLimit(`demo-send:email:${email}`, 3, 3600)) &&
				(await consumeRateLimit(`demo-send:ip:${event.getClientAddress()}`, 10, 3600)) &&
				(await consumeRateLimit('demo-send:global', 300, 86_400));
			if (!allowed) {
				return fail(429, {
					values,
					message: "You've reached the demo's email limit — please try again in an hour."
				});
			}
		}

		let cust = existing;
		if (existing) {
			await db
				.update(customer)
				.set({
					firstName,
					phone: phone || existing.phone,
					birthdayMonth: birthdayMonth ?? existing.birthdayMonth,
					birthdayDay: birthdayDay ?? existing.birthdayDay
				})
				.where(eq(customer.id, existing.id));
		} else {
			try {
				[cust] = await db
					.insert(customer)
					.values({
						restaurantId: rest.id,
						firstName,
						email,
						phone: phone || null,
						birthdayMonth,
						birthdayDay,
						consentAt: new Date()
					})
					.returning();
			} catch (e) {
				// Double submit race on the (restaurant, email) unique index
				if (isUniqueViolation(e)) {
					return fail(409, { values, message: 'Looks like you just signed up — check your email.' });
				}
				throw e;
			}
		}

		// Issue an offer unless the customer already holds an active one. An
		// existing customer with no offer at all (partial earlier failure) is
		// treated as new and gets one.
		let activeOffer = existingActive ? latestOffer : undefined;
		const status = activeOffer ? ('resent' as const) : ('new' as const);
		for (let attempt = 1; !activeOffer; attempt++) {
			try {
				[activeOffer] = await db
					.insert(offer)
					.values({
						token: generateOfferToken(),
						restaurantId: rest.id,
						customerId: cust!.id,
						code: generateOfferCode(rest.codePrefix),
						description: rest.offerDescription,
						expiresAt: new Date(Date.now() + rest.offerExpiryDays * DAY_MS)
					})
					.returning();
			} catch (e) {
				if (!isUniqueViolation(e) || attempt >= 3) throw e;
			}
		}

		// The real "inbox moment". A failed send is non-fatal: the on-screen
		// flow continues either way (with onboarding@resend.dev only the Resend
		// account owner's address actually receives mail).
		const sent = await sendEmail(
			email,
			welcomeOfferEmail({
				restaurantName: rest.name,
				firstName,
				offerDescription: activeOffer.description,
				code: activeOffer.code,
				offerUrl: `${event.url.origin}/offer/${activeOffer.token}`,
				expiresAt: activeOffer.expiresAt
			})
		);
		if (sent.ok && !activeOffer.welcomeSentAt) {
			await db
				.update(offer)
				.set({ welcomeSentAt: new Date() })
				.where(eq(offer.id, activeOffer.id));
		}

		// Sales-lead capture — stored separately from demo customer data and
		// never purged. Failures must never block the signup.
		if (rest.isDemo && lead) {
			try {
				const [row] = await db.insert(demoLead).values({ name: firstName, email }).returning();
				if (env.LEAD_NOTIFY_EMAIL) {
					const notified = await sendEmail(
						env.LEAD_NOTIFY_EMAIL,
						leadNotificationEmail({ name: firstName, email, createdAt: row.createdAt })
					);
					if (notified.ok) {
						await db
							.update(demoLead)
							.set({ notifiedAt: new Date() })
							.where(eq(demoLead.id, row.id));
					}
				}
			} catch (e) {
				console.error('demo lead capture failed', e);
			}
		}

		if (rest.isDemo) {
			event.cookies.set(DEMO_OFFER_COOKIE, activeOffer.token, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				maxAge: 7 * 86_400
			});
		}

		return { status, token: activeOffer.token, emailSent: sent.ok };
	}
};
