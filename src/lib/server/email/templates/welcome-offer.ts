import type { EmailMessage } from '../resend';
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
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** The tracked /go/{token} link to the restaurant's own ordering site. */
  offerUrl: string;
  unsubscribeUrl: string;
  // The restaurant's own address, so a guest replying to this email ("can I
  // book a table?") reaches them rather than the send-only sender.
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
}

/** The plain-text offer block the templates share: code line (if any) + link. */
export function offerTextLines(data: { promoCode: string | null; offerUrl: string }): string {
  return `${data.promoCode ? `Use code at checkout: ${data.promoCode}\n` : ''}Order here: ${data.offerUrl}`;
}

export function welcomeOfferEmail(data: OfferEmailData): EmailMessage {
  const subject = `Welcome to ${data.restaurantName} — your gift is inside`;
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: data.offerDescription,
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, here's something for your next order:`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode })}
${paragraph(
  data.promoCode
    ? 'Use the link below to order and enter the code at checkout.'
    : 'Use the link below to order — your gift comes with it.',
  { muted: true }
)}
${button(data.offerUrl, 'Order now')}
${note('See you soon!')}`
  });
  const text = `You're officially a VIP, ${firstName(data.name)}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift:

${data.offerDescription}

${offerTextLines(data)}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
