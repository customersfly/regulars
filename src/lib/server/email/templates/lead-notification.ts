import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { PALETTE, detailRows, emailShell, escapeHtml, heading, paragraph } from './layout';

export interface LeadNotificationData {
  name: string;
  email: string;
  // Null on leads captured before phone collection existed; the row is omitted.
  phone: string | null;
  createdAt: Date;
}

// Internal alert to CustomersFly (LEAD_NOTIFY_EMAIL) when a demo visitor
// checks "I run a restaurant — tell me about CustomersFly."
export function leadNotificationEmail(data: LeadNotificationData): EmailMessage {
  const subject = `New demo lead: ${data.name}`;
  const link = (scheme: string, value: string) =>
    `<a href="${scheme}:${escapeHtml(value)}" style="color:${PALETTE.ink};">${escapeHtml(value)}</a>`;
  const rows: [string, string][] = [
    ['Name', escapeHtml(data.name)],
    ['Email', link('mailto', data.email)],
    ...(data.phone ? [['Phone', link('tel', data.phone)] as [string, string]] : []),
    ['Signed up', escapeHtml(formatOfferDate(data.createdAt, 'UTC'))]
  ];
  const html = emailShell({
    brandName: 'CustomersFly',
    platform: true,
    preheader: `${data.name} tried the demo and wants to hear from you`,
    contentHtml: `
${heading('New sales lead from the demo')}
${paragraph('Someone went through the demo and checked <em>"I run a restaurant — tell me about CustomersFly."</em>', { margin: '0 0 16px' })}
${detailRows(rows)}`
  });
  const text = `New sales lead from the demo.

Name: ${data.name}
Email: ${data.email}
${data.phone ? `Phone: ${data.phone}\n` : ''}Signed up: ${formatOfferDate(data.createdAt, 'UTC')}

They checked "I run a restaurant — tell me about CustomersFly."`;
  return { subject, html, text };
}
