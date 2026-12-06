import { getRequestEvent } from '$app/server';
import { BETTER_AUTH_SECRET, ORIGIN } from '$app/env/private';
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2';
import { APIError } from 'better-auth/api';
import { getSessionCookie } from 'better-auth/cookies';
import { betterAuth } from 'better-auth/minimal';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { db, type Db } from '#lib/server/db/index.js';
import { account, session, user, verification } from '#lib/server/db/schema.js';
import { sendEmail } from '#lib/server/email/send.js';
import { signInCodeEmail } from '#lib/server/email/sign-in-code.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';

/** Who is signed in, as `locals.user` and the root layout carry it. */
export interface SessionUser {
	id: string;
	email: string;
	name: string;
	/** Owners have no role: what they reach is their `restaurant_member` rows. */
	role: 'admin' | null;
}

export const CODE_EXPIRY_SECONDS = 600;

/**
 * The email-OTP plugin's HTTP endpoints, switched off: codes are requested and checked only
 * through `requestSignInCode` and `verifySignInCode`, behind our rate limits. Re-check this
 * list when upgrading better-auth.
 */
const OTP_HTTP_PATHS = [
	'/email-otp/send-verification-otp',
	'/email-otp/check-verification-otp',
	'/email-otp/verify-email',
	'/email-otp/request-email-change',
	'/email-otp/change-email',
	'/email-otp/request-password-reset',
	'/email-otp/reset-password',
	'/forget-password/email-otp',
	'/sign-in/email-otp'
];

// `npm run auth:schema` mirrors the table-shaping options here (the role field, the plugin).
function createAuth(database: Db) {
	return betterAuth({
		baseURL: ORIGIN || undefined,
		secret: BETTER_AUTH_SECRET || undefined,
		database: drizzleAdapter(database, {
			provider: 'pg',
			schema: { user, session, account, verification }
		}),
		user: { additionalFields: { role: { type: 'string', required: false, input: false } } },
		disabledPaths: OTP_HTTP_PATHS,
		plugins: [
			emailOTP({
				// Only provisioned accounts sign in; an unknown address is sent nothing.
				disableSignUp: true,
				storeOTP: 'hashed',
				expiresIn: CODE_EXPIRY_SECONDS,
				async sendVerificationOTP({ email, otp }) {
					const outcome = await sendEmail(signInCodeEmail(email, otp, CODE_EXPIRY_SECONDS / 60));
					if (outcome.status === 'failed' || outcome.status === 'throttled') {
						console.error(`auth: sign-in code email to an account failed: ${outcome.error}`);
					}
				}
			}),
			sveltekitCookies(getRequestEvent) // must be the last plugin
		]
	});
}

type Auth = ReturnType<typeof createAuth>;

// One instance per database: per request in production, one for the dev or test PGlite.
const instances = new WeakMap<Db, Auth>();

export function auth(): Auth {
	const database = db();
	let instance = instances.get(database);
	if (!instance) {
		instance = createAuth(database);
		instances.set(database, instance);
	}
	return instance;
}

/** The signed-in user, or null. Touches the database only when a session cookie is present. */
export async function sessionUser(headers: Headers): Promise<SessionUser | null> {
	if (!getSessionCookie(headers)) return null;
	const found = await auth().api.getSession({ headers });
	return found ? toSessionUser(found.user) : null;
}

/**
 * Emails a sign-in code if `email` belongs to an account. An unknown address, a sent code and
 * a failed send all answer 'sent', or the form would reveal which addresses are accounts.
 */
export async function requestSignInCode(email: string, ip: string): Promise<'sent' | 'limited'> {
	const address = email.trim().toLowerCase();
	// Narrowest first: a client over its own cap must not spend the one every sign-in shares.
	const allowed =
		(await consumeRateLimit(`signin:ip:${ip}`, 10, 3600)) &&
		(await consumeRateLimit(`signin:email:${address}`, 5, 3600)) &&
		(await consumeRateLimit('signin:global', 500, 86_400));
	if (!allowed) return 'limited';
	try {
		await auth().api.sendVerificationOTP({ body: { email: address, type: 'sign-in' } });
	} catch (e) {
		console.error(`auth: requesting a sign-in code failed: ${(e as Error).message}`);
	}
	return 'sent';
}

/**
 * Signs in with an emailed code, setting the session cookie on the current request. Null for a
 * wrong, expired or used-up code: one answer for all, so the form reveals nothing.
 */
export async function verifySignInCode(email: string, code: string): Promise<SessionUser | null> {
	try {
		const { user } = await auth().api.signInEmailOTP({
			body: { email: email.trim().toLowerCase(), otp: code.trim() }
		});
		return toSessionUser(user);
	} catch (e) {
		if (e instanceof APIError) return null;
		throw e;
	}
}

function toSessionUser(found: { id: string; email: string; name: string; role?: unknown }) {
	return {
		id: found.id,
		email: found.email,
		name: found.name,
		role: found.role === 'admin' ? 'admin' : null
	} satisfies SessionUser;
}
