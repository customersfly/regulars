import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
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

export interface BirthdayEmailData {
  restaurantName: string;
  name: string;
  offerDescription: string;
  offerCode: string;
  offerUrl: string;
  expiresAt: Date;
  timeZone: string;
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
  const expires = formatOfferDate(data.expiresAt, data.timeZone);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
${heading(`Happy birthday, ${firstName(data.name)}!`)}
${paragraph(`Everyone at ${escapeHtml(data.restaurantName)} hopes you have a wonderful day. Here is something from us to mark it.`)}
${offerTicket({ description: data.offerDescription, code: data.offerCode, expires })}
${paragraph('Show it to a member of staff on your next visit.', { muted: true })}
${button(data.offerUrl, 'View your offer')}`
  });

  const text = `Happy birthday, ${firstName(data.name)}!

Everyone at ${data.restaurantName} hopes you have a wonderful day. Here is something from us to mark it.

${data.offerDescription}

Your offer code: ${data.offerCode}
View your offer: ${data.offerUrl}

Valid until ${expires}.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;

  return {
    subject: `Happy birthday from ${data.restaurantName}`,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
