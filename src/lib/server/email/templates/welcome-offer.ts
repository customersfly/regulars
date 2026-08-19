import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { firstName } from '$lib/guest-name';
import {
  button,
  emailShell,
  escapeHtml,
  heading,
  note,
  offerTicket,
  paragraph,
  textFooter
} from './layout';

export interface OfferEmailData {
  restaurantName: string;
  name: string;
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
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
}

export function welcomeOfferEmail(data: OfferEmailData): EmailMessage {
  const subject = `Welcome to ${data.restaurantName} — your gift is inside`;
  const expires = formatOfferDate(data.expiresAt, data.timeZone);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `${data.offerDescription} — valid until ${expires}`,
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, here's something for your next visit:`)}
${offerTicket({ description: data.offerDescription, code: data.code, expires })}
${paragraph('Show this email — or the offer page below — to a member of staff on your next visit.', { muted: true })}
${button(data.offerUrl, 'View your offer')}
${note('See you soon!')}`
  });
  const text = `You're officially a VIP, ${firstName(data.name)}!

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
