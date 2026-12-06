import { dev } from '$app/env';
import { EMAIL_FROM, RESEND_API_KEY } from '$app/env/private';
import { Resend } from 'resend';
import { brand } from '#lib/brand.js';

export interface Email {
	to: string | string[];
	subject: string;
	html: string;
	text: string;
	/** The display name on the From line; the address is always EMAIL_FROM. */
	fromName?: string;
	replyTo?: string;
	headers?: Record<string, string>;
	tags?: { name: string; value: string }[];
	/** Resend sends a repeated key once, so a retried call cannot mail twice. */
	idempotencyKey?: string;
}

/**
 * What became of a send. `throttled` means Resend refused on our account's limits and nothing
 * was sent, so the recipient is still owed it. `unconfigured` means no provider was called.
 */
export type EmailOutcome =
	| { status: 'sent'; id: string }
	| { status: 'throttled'; error: string }
	| { status: 'unconfigured' }
	| { status: 'failed'; error: string };

const THROTTLES = new Set([
	'rate_limit_exceeded',
	'daily_quota_exceeded',
	'monthly_quota_exceeded'
]);

// Generous: a send cut short is reported failed though the mail may well arrive.
const TIMEOUT_MS = 8_000;

export function isEmailConfigured(): boolean {
	return Boolean(RESEND_API_KEY && EMAIL_FROM);
}

/** Sends one email through Resend. Never throws. */
export async function sendEmail(email: Email): Promise<EmailOutcome> {
	if (!isEmailConfigured()) {
		logUnsent(email);
		return { status: 'unconfigured' };
	}
	// JSON.stringify quotes the name, so a restaurant called `A, B <c>` cannot break the header.
	const from = `${JSON.stringify(email.fromName ?? brand.name)} <${EMAIL_FROM}>`;
	try {
		const { data, error } = await new Resend(RESEND_API_KEY).emails.send(
			{
				from,
				to: email.to,
				subject: email.subject,
				html: email.html,
				text: email.text,
				replyTo: email.replyTo,
				headers: email.headers,
				tags: email.tags
			},
			{ idempotencyKey: email.idempotencyKey, signal: AbortSignal.timeout(TIMEOUT_MS) }
		);
		if (error) {
			console.error(`email: "${email.subject}" refused: ${error.name}: ${error.message}`);
			return THROTTLES.has(error.name)
				? { status: 'throttled', error: error.message }
				: { status: 'failed', error: error.message };
		}
		return { status: 'sent', id: data.id };
	} catch (e) {
		const message = e instanceof Error ? e.message : String(e);
		console.error(`email: "${email.subject}" failed: ${message}`);
		return { status: 'failed', error: message };
	}
}

/** In dev the whole message goes to the terminal, sign-in codes included; never in production. */
function logUnsent(email: Email): void {
	if (!dev) {
		console.warn(`email: RESEND_API_KEY or EMAIL_FROM is not set; "${email.subject}" not sent`);
		return;
	}
	console.log(
		`\n--- email (not sent: no RESEND_API_KEY) ---\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n---\n`
	);
}
