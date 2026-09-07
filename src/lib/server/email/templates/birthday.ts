import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import {
  button,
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
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** The tracked /go/{token} link — see `OfferEmailData`. */
  offerUrl: string;
  /** `restaurant.redemption`, as the column's string — see `OfferEmailData`. */
  redemption?: string;
  unsubscribeUrl: string;
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
}

/**
 * The birthday offer (functional spec §4).
 *
 * Its own template rather than a `broadcastEmail` with birthday words in the
 * body: a broadcast's copy is written by the restaurant each time, while this
 * is sent by a machine on a day nobody is watching, so the wording has to be
 * right without anyone proofreading it. Only the offer text is the
 * restaurant's; the greeting around it is ours.
 *
 * Deliberately does not say how old anyone is. Signup collects month and day
 * with no year — see the birthday CHECK on `customer` — so the age is not ours
 * to guess, and guessing wrong is worse than staying quiet.
 */
export function birthdayEmail(data: BirthdayEmailData): EmailMessage {
  const cta = offerCta(data.redemption, data.promoCode, 'treat');
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
${heading(`Happy birthday, ${firstName(data.name)}!`)}
${paragraph(`Everyone at ${escapeHtml(data.restaurantName)} hopes you have a wonderful day. Here is something from us to mark it.`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode })}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button)}`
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
