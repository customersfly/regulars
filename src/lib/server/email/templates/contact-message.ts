import type { EmailMessage } from '../resend';
import {
  PALETTE,
  detailRows,
  emailShell,
  escapeHtml,
  heading,
  note,
  paragraph,
  quoteBlock
} from './layout';

export interface ContactMessageData {
  name: string;
  email: string;
  /** Optional on the form; the row is omitted rather than shown blank. */
  restaurant: string | null;
  phone: string | null;
  message: string;
}

/**
 * The /contact form, delivered to LEAD_NOTIFY_EMAIL — the same inbox the demo
 * lead alert lands in, since both are "a restaurant owner to call".
 *
 * Two things it deliberately is not. It is not sent to the person who wrote
 * it: nothing on this path mails a stranger, so the form cannot be used to
 * post mail to an address its submitter does not own. And the reply address is
 * theirs — `sendEmail`'s `replyTo`, set by the route — because EMAIL_FROM is
 * send-only, and hitting Reply on this alert is the whole point of it.
 */
export function contactMessageEmail(data: ContactMessageData): EmailMessage {
  const who = data.restaurant ? `${data.name} — ${data.restaurant}` : data.name;
  const subject = `Contact form: ${who}`;
  const link = (scheme: string, value: string) =>
    `<a href="${scheme}:${escapeHtml(value)}" style="color:${PALETTE.ink};">${escapeHtml(value)}</a>`;
  const rows: [string, string][] = [
    ['Name', escapeHtml(data.name)],
    ['Email', link('mailto', data.email)],
    ...(data.phone ? [['Phone', link('tel', data.phone)] as [string, string]] : []),
    ...(data.restaurant ? [['Restaurant', escapeHtml(data.restaurant)] as [string, string]] : [])
  ];
  const html = emailShell({
    brandName: 'CustomersFly',
    platform: true,
    preheader: `${data.name} wrote in through the contact page`,
    contentHtml: `
${heading('Someone wrote in from the contact page')}
${paragraph('Reply to this email and it goes straight back to them.', { margin: '0 0 16px' })}
${detailRows(rows)}
${quoteBlock(data.message, 'What they wrote')}
${note('Sent from the form at customersfly.com/contact.')}`
  });
  const text = `Someone wrote in from the contact page.
Reply to this email and it goes straight back to them.

Name: ${data.name}
Email: ${data.email}
${data.phone ? `Phone: ${data.phone}\n` : ''}${data.restaurant ? `Restaurant: ${data.restaurant}\n` : ''}
What they wrote:

${data.message}

---
Sent from the form at customersfly.com/contact.`;
  return { subject, html, text };
}
