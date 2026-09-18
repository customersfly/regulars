import type { EmailMessage } from '../resend';
import { button, emailInk, emailShell, escapeHtml, heading, paragraph, textFooter } from './layout';

export interface ConfirmResubscribeData {
  restaurantName: string;
  /** The tokenised /resubscribe link, the only thing that can clear the opt-out. */
  resubscribeUrl: string;
  contactEmail?: string;
  postalAddress?: string;
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/**
 * The one email an opted-out address may still receive. It carries no
 * unsubscribe link (the reader is already unsubscribed), which is why it is
 * excluded from the shared unsubscribe-link check in templates.spec.ts.
 */
export function confirmResubscribeEmail(data: ConfirmResubscribeData): EmailMessage {
  const subject = `Confirm your subscription to ${data.restaurantName}`;
  const ink = emailInk(data.accent);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    postalAddress: data.postalAddress,
    preheader: `Confirm you'd like to rejoin the ${data.restaurantName} VIP list`,
    contentHtml: `
${heading('One quick confirmation')}
${paragraph(`You, or someone using your email address, asked to rejoin the ${escapeHtml(data.restaurantName)} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.`)}
${button(data.resubscribeUrl, 'Yes, resubscribe me', ink)}
${paragraph("If this wasn't you, just ignore this email. Nothing changes and you'll stay unsubscribed.", { muted: true, margin: '0' })}`
  });
  const text = `One quick confirmation

You, or someone using your email address, asked to rejoin the ${data.restaurantName} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.

Confirm here: ${data.resubscribeUrl}

If this wasn't you, just ignore this email. Nothing changes and you'll stay unsubscribed.${textFooter(data.restaurantName, undefined, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
