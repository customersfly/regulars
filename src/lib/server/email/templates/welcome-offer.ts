import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { button, codeBlock, emailShell, escapeHtml, textFooter } from './layout';

export interface OfferEmailData {
  restaurantName: string;
  firstName: string;
  offerDescription: string;
  code: string;
  offerUrl: string;
  expiresAt: Date;
  timeZone: string;
  unsubscribeUrl: string;
  // The restaurant's own address, so a guest replying to this email ("can I
  // book a table?") reaches them rather than the send-only sender.
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
}

export function welcomeOfferEmail(data: OfferEmailData): EmailMessage {
  const subject = `Welcome to ${data.restaurantName} — your gift is inside`;
  const expires = formatOfferDate(data.expiresAt, data.timeZone);
  const html = emailShell({
    brandName: data.restaurantName,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `${data.offerDescription} — valid until ${expires}`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">You're officially a VIP, ${escapeHtml(data.firstName)}!</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 8px;">Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, here's something for your next visit:</p>
<p style="font-size:17px;font-weight:600;line-height:1.5;margin:16px 0;color:#1c1917;">${escapeHtml(data.offerDescription)}</p>
${codeBlock(data.code)}
<p style="font-size:14px;line-height:1.6;margin:0;color:#57534e;">Show this email — or the offer page below — to a member of staff on your next visit. Valid until <strong>${expires}</strong>. One-time use.</p>
${button(data.offerUrl, 'View your offer')}
<p style="font-size:13px;line-height:1.6;margin:0;color:#a8a29e;">See you soon!</p>`
  });
  const text = `You're officially a VIP, ${data.firstName}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift:

${data.offerDescription}

Your offer code: ${data.code}
View your offer: ${data.offerUrl}

Show this to a member of staff on your next visit. Valid until ${expires}. One-time use.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
