import { env } from '$env/dynamic/private';
import { Resend } from 'resend';

export interface EmailMessage {
	subject: string;
	html: string;
	text: string;
}

let client: Resend | undefined;

/**
 * Sends an email via Resend using the configured EMAIL_FROM sender.
 * Never throws — callers treat a failed send as non-fatal and keep the
 * on-screen flow going (with onboarding@resend.dev, Resend only delivers
 * to the account owner's address and errors for everyone else).
 */
export async function sendEmail(
	to: string,
	message: EmailMessage
): Promise<{ ok: boolean; error?: string }> {
	if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
		console.error('email: RESEND_API_KEY or EMAIL_FROM is not set, skipping send');
		return { ok: false, error: 'Email is not configured' };
	}
	client ??= new Resend(env.RESEND_API_KEY);
	try {
		const { error } = await client.emails.send({
			from: env.EMAIL_FROM,
			to,
			subject: message.subject,
			html: message.html,
			text: message.text
		});
		if (error) {
			console.error(`email: send to ${to} failed: ${error.name}: ${error.message}`);
			return { ok: false, error: error.message };
		}
		return { ok: true };
	} catch (e) {
		console.error(`email: send to ${to} threw`, e);
		return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
	}
}
