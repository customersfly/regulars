import { brand } from '#lib/brand.js';
import type { Email } from '#lib/server/email/send.js';

/**
 * The emailed sign-in code for owners and admins. No unsubscribe link: it is not marketing
 * mail, and it only goes to someone who just asked for it on the sign-in page.
 */
export function signInCodeEmail(to: string, code: string, expiresMinutes: number): Email {
	const subject = `Your ${brand.name} sign-in code`;
	const intro = `Enter this code on the ${brand.name} sign-in page to finish signing in.`;
	const expiry = `It expires in ${expiresMinutes} minutes and can only be used once.`;
	const ignore =
		'If you didn’t try to sign in, you can ignore this email. Nobody can get in without the code.';
	const text = `${subject}\n\nSign-in code: ${code}\n\n${intro} ${expiry}\n\n${ignore}`;
	const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f6f1e7;color:#1f1d1a;font-family:Rubik,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;">${code} · expires in ${expiresMinutes} minutes</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:22px;">
<tr><td style="padding:32px;">
<p style="margin:0 0 20px;font-size:15px;font-weight:700;">${escape(brand.name)}</p>
<h1 style="margin:0 0 12px;font-size:28px;line-height:1.15;font-weight:800;letter-spacing:-0.02em;">Your sign-in code</h1>
<p style="margin:0;font-size:16px;line-height:1.55;">${escape(intro)}</p>
<p style="margin:20px 0;padding:16px 20px;border:1px solid #e4dccb;border-radius:14px;font-family:Menlo,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.2em;">${code}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#5c564d;">${escape(expiry)}</p>
<p style="margin:0;font-size:14px;line-height:1.55;color:#5c564d;">${escape(ignore)}</p>
</td></tr></table>
</body></html>`;
	return { to, subject, html, text };
}

function escape(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}
