import { dev } from '$app/env';
import { LEAD_NOTIFY_EMAIL } from '$app/env/private';
import { brand } from '#lib/brand.js';
import { sendEmail } from '#lib/server/email/send.js';
import { clientKey } from '#lib/server/client-address.js';
import { consumeRateLimit, contactKey } from '#lib/server/rate-limit.js';
import { EMAIL_RE } from '#lib/validation.js';

/** The public contact form. It stores nothing and sends no automatic reply. */

export interface ContactMessage {
  name: string;
  email: string;
  restaurant: string;
  phone: string;
  message: string;
}

export const MESSAGE_MAX = 5000;
const MESSAGE_MIN = 10;
const FIELD_MAX = 160;
const EMAIL_MAX = 254;

/** Every field that is wrong, in the order the form shows them, so one post reports them all. */
export function contactProblems(input: ContactMessage): [keyof ContactMessage, string][] {
  const problems: [keyof ContactMessage, string][] = [];
  if (!input.name) problems.push(['name', 'Enter your name.']);
  else if (input.name.length > FIELD_MAX) problems.push(['name', 'Shorten your name to fit.']);
  if (!EMAIL_RE.test(input.email) || input.email.length > EMAIL_MAX) {
    problems.push(['email', 'Enter an email address we can reply to, like name@example.com.']);
  }
  if (input.restaurant.length > FIELD_MAX) {
    problems.push(['restaurant', 'Shorten the restaurant’s name to fit.']);
  }
  if (input.phone.length > FIELD_MAX) problems.push(['phone', 'Shorten the number to fit.']);
  if (input.message.length < MESSAGE_MIN) {
    problems.push(['message', 'Write a line or two about what you need.']);
  } else if (input.message.length > MESSAGE_MAX) {
    problems.push(['message', 'Trim the message to fit, or email us instead.']);
  }
  return problems;
}

/** Who hears about contact messages: `LEAD_NOTIFY_EMAIL`, else the brand's contact address. */
export function notifyRecipients(): string[] {
  const listed = LEAD_NOTIFY_EMAIL.split(',')
    .map((address) => address.trim())
    .filter(Boolean);
  return listed.length ? listed : [brand.contactEmail];
}

/**
 * Emails a checked message to the operator, replying to the sender. 'limited' when a rate limit
 * refused it, 'lost' when the send failed: nothing is stored, so the page must say so.
 */
export async function sendContactMessage(
  input: ContactMessage,
  ip: string,
): Promise<'sent' | 'limited' | 'lost'> {
  const email = input.email.toLowerCase();
  // Narrowest first: a client over its own cap must not spend the one the whole form shares.
  const allowed =
    (await consumeRateLimit(`contact:ip:${clientKey(ip)}`, 5, 3600)) &&
    (await consumeRateLimit(`contact:email:${await contactKey(email)}`, 5, 3600)) &&
    (await consumeRateLimit('contact:global', 300, 86_400));
  if (!allowed) return 'limited';

  const details = [
    ['Name', input.name],
    ['Email', email],
    ['Restaurant', input.restaurant],
    ['Phone', input.phone],
  ].filter(([, value]) => value);
  const subject = `Contact: ${input.name}${input.restaurant ? ` · ${input.restaurant}` : ''}`;
  const text = `${details.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\n${input.message}\n\nReply to this email to answer ${input.name}.`;
  const html = [
    ...details.map(([label, value]) => `<p><strong>${label}:</strong> ${escape(value)}</p>`),
    `<p style="white-space:pre-wrap">${escape(input.message)}</p>`,
    `<p>Reply to this email to answer ${escape(input.name)}.</p>`,
  ].join('\n');

  // EMAIL_FROM is send-only, so without `replyTo` a reply would reach nobody.
  const outcome = await sendEmail({ to: notifyRecipients(), subject, text, html, replyTo: email });
  // Unconfigured, dev printed it to the terminal; a deployment has lost it.
  return outcome.status === 'sent' || (dev && outcome.status === 'unconfigured') ? 'sent' : 'lost';
}

function escape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
