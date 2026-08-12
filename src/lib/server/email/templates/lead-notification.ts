import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { emailShell, escapeHtml } from './layout';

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
  const html = emailShell({
    brandName: 'CustomersFly',
    preheader: `${data.name} tried the demo and wants to hear from you`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">New sales lead from the demo</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 16px;">Someone went through the demo and checked <em>"I run a restaurant — tell me about CustomersFly."</em></p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.8;">
<tr><td style="color:#78716c;padding-right:16px;">Name</td><td style="font-weight:600;">${escapeHtml(data.name)}</td></tr>
<tr><td style="color:#78716c;padding-right:16px;">Email</td><td style="font-weight:600;"><a href="mailto:${escapeHtml(data.email)}" style="color:#1c1917;">${escapeHtml(data.email)}</a></td></tr>
${data.phone ? `<tr><td style="color:#78716c;padding-right:16px;">Phone</td><td style="font-weight:600;"><a href="tel:${escapeHtml(data.phone)}" style="color:#1c1917;">${escapeHtml(data.phone)}</a></td></tr>\n` : ''}<tr><td style="color:#78716c;padding-right:16px;">Signed up</td><td>${formatOfferDate(data.createdAt, 'UTC')}</td></tr>
</table>`
  });
  const text = `New sales lead from the demo.

Name: ${data.name}
Email: ${data.email}
${data.phone ? `Phone: ${data.phone}\n` : ''}Signed up: ${formatOfferDate(data.createdAt, 'UTC')}

They checked "I run a restaurant — tell me about CustomersFly."`;
  return { subject, html, text };
}
