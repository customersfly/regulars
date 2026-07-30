import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { button, codeBlock, emailShell, escapeHtml, textFooter } from './layout';

export interface BirthdayEmailData {
  restaurantName: string;
  firstName: string;
  offerDescription: string;
  offerCode: string;
  offerUrl: string;
  expiresAt: Date;
  timeZone: string;
  unsubscribeUrl: string;
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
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
  const html = emailShell({
    brandName: data.restaurantName,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 16px;color:#1c1917;">Happy birthday, ${escapeHtml(data.firstName)}!</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">Everyone at ${escapeHtml(data.restaurantName)} hopes you have a wonderful day. Here is something from us to mark it.</p>
<p style="font-size:17px;font-weight:600;line-height:1.5;margin:20px 0 0;color:#1c1917;">${escapeHtml(data.offerDescription)}</p>
${codeBlock(data.offerCode)}
<p style="font-size:14px;line-height:1.6;margin:0;color:#57534e;">Valid until <strong>${formatOfferDate(data.expiresAt, data.timeZone)}</strong>. Show it to a member of staff on your next visit.</p>
${button(data.offerUrl, 'View your offer')}`
  });

  const text = `Happy birthday, ${data.firstName}!

Everyone at ${data.restaurantName} hopes you have a wonderful day. Here is something from us to mark it.

${data.offerDescription}

Your offer code: ${data.offerCode}
View your offer: ${data.offerUrl}

Valid until ${formatOfferDate(data.expiresAt, data.timeZone)}.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;

  return {
    subject: `Happy birthday from ${data.restaurantName}`,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
