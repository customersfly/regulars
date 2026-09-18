import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import {
  button,
  emailInk,
  emailShell,
  escapeHtml,
  heading,
  offerTicket,
  paragraph,
  textFooter
} from './layout';
import { offerCta, offerTextLines } from './welcome-offer';

export interface BirthdayEmailData {
  restaurantName: string;
  name: string;
  offerDescription: string;
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
  /** `restaurant.redemption`, as the column's string. */
  redemption?: string;
  unsubscribeUrl: string;
  contactEmail?: string;
  /** For the compliance footer. */
  postalAddress?: string;
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/** The birthday offer. Never says how old anyone is: signup collects no year. */
export function birthdayEmail(data: BirthdayEmailData): EmailMessage {
  const cta = offerCta(data.redemption, data.promoCode, 'treat');
  const ink = emailInk(data.accent);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
${heading(`Happy birthday, ${firstName(data.name)}!`)}
${paragraph(`Everyone at ${escapeHtml(data.restaurantName)} hopes you have a wonderful day. Here is something from us to mark it.`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode }, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`
  });

  const text = `Happy birthday, ${firstName(data.name)}!

Everyone at ${data.restaurantName} hopes you have a wonderful day. Here is something from us to mark it.

${data.offerDescription}

${offerTextLines(data, 'treat')}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;

  return {
    subject: `Happy birthday from ${data.restaurantName}`,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
