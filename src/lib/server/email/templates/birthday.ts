import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import {
  button,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  offerTicket,
  paragraph,
  type GuestLetterhead
} from './layout';
import { offerCta, offerTextLines } from './welcome-offer';

export interface BirthdayEmailData extends GuestLetterhead {
  offerDescription: string;
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
  /** `restaurant.redemption`, as the column's string. */
  redemption?: string;
}

/** The birthday offer. Never says how old anyone is: signup collects no year. */
export function birthdayEmail(data: BirthdayEmailData): EmailMessage {
  const cta = offerCta(data.redemption, data.promoCode, 'treat');
  const ink = emailInk(data.accent);
  return guestEmail(data, {
    subject: `Happy birthday from ${data.restaurantName}`,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
${heading(`Happy birthday, ${firstName(data.name)}!`)}
${paragraph(`Everyone at ${escapeHtml(data.restaurantName)} hopes you have a wonderful day. Here is something from us to mark it.`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode }, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `Happy birthday, ${firstName(data.name)}!

Everyone at ${data.restaurantName} hopes you have a wonderful day. Here is something from us to mark it.

${data.offerDescription}

${offerTextLines(data, 'treat')}`
  });
}
