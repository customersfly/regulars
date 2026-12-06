import { brand } from '#lib/brand.js';
import type { Email } from '#lib/server/email/send.js';

/**
 * The note an owner gets when an operator gives them a restaurant: where to sign in, and that
 * there is no password. Operational mail, so no unsubscribe link; a reply reaches the operator.
 */
export function ownerInviteEmail(
	to: string,
	invite: { name: string; restaurantName: string; loginUrl: string }
): Email {
	const subject = `You can now see ${invite.restaurantName} on ${brand.name}`;
	const greeting = `Hi ${invite.name.split(/\s+/)[0] || 'there'},`;
	const body = `You have been added to ${invite.restaurantName} on ${brand.name}, where you can see who joined your guest list, which offers they used and how many came back.`;
	const how = `Sign in at ${invite.loginUrl} with this email address. There is no password: we email you a six-digit code each time.`;
	const text = `${greeting}\n\n${body}\n\n${how}\n\nQuestions? Reply to this email.`;
	const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f6f1e7;color:#1f1d1a;font-family:Rubik,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:22px;">
<tr><td style="padding:32px;">
<p style="margin:0 0 20px;font-size:15px;font-weight:700;">${escape(brand.name)}</p>
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-0.02em;">${escape(invite.restaurantName)} is ready for you</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.55;">${escape(greeting)}</p>
<p style="margin:0 0 20px;font-size:16px;line-height:1.55;">${escape(body)}</p>
<p style="margin:0 0 20px;"><a href="${escape(invite.loginUrl)}" style="display:inline-block;padding:14px 22px;border-radius:14px;background:#1f1d1a;color:#ffffff;font-weight:700;text-decoration:none;">Sign in to ${escape(brand.name)}</a></p>
<p style="margin:0;font-size:14px;line-height:1.55;color:#5c564d;">There is no password: we email you a six-digit code each time you sign in. Questions? Reply to this email.</p>
</td></tr></table>
</body></html>`;
	return { to, subject, html, text, replyTo: brand.contactEmail };
}

function escape(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}
