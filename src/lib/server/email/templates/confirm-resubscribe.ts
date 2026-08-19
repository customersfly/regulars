import type { EmailMessage } from '../resend';
import { button, emailShell, escapeHtml, heading, paragraph, textFooter } from './layout';

export interface ConfirmResubscribeData {
  restaurantName: string;
  /** The tokenised /resubscribe link — the only thing that can clear the opt-out. */
  resubscribeUrl: string;
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
}

/**
 * The one email an opted-out address may still receive: a confirmation that
 * someone asked to rejoin, sent in direct response to that request.
 *
 * It carries no unsubscribe link, and deliberately so — the reader is already
 * unsubscribed, and offering to unsubscribe them again would be circular. That
 * is also why it is the single template excluded from the shared
 * "every guest email carries an unsubscribe link" check in templates.spec.ts.
 *
 * The copy has to work for two readers at once: the guest who really did just
 * fill in the form, and the person whose address someone else typed in. Hence
 * "you — or someone using your email address", and an explicit promise that
 * ignoring it changes nothing.
 */
export function confirmResubscribeEmail(data: ConfirmResubscribeData): EmailMessage {
  const subject = `Confirm your subscription to ${data.restaurantName}`;
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    postalAddress: data.postalAddress,
    preheader: `Confirm you'd like to rejoin the ${data.restaurantName} VIP list`,
    contentHtml: `
${heading('One quick confirmation')}
${paragraph(`You — or someone using your email address — asked to rejoin the ${escapeHtml(data.restaurantName)} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.`)}
${button(data.resubscribeUrl, 'Yes, resubscribe me')}
${paragraph("If this wasn't you, just ignore this email — nothing changes and you'll stay unsubscribed.", { muted: true, margin: '0' })}`
  });
  const text = `One quick confirmation

You — or someone using your email address — asked to rejoin the ${data.restaurantName} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.

Confirm here: ${data.resubscribeUrl}

If this wasn't you, just ignore this email — nothing changes and you'll stay unsubscribed.${textFooter(data.restaurantName, undefined, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
