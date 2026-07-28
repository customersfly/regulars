import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import { button, codeBlock, emailShell, escapeHtml, textFooter } from './layout';

export interface BroadcastOffer {
  description: string;
  code: string;
  url: string;
  expiresAt: Date;
  timeZone: string;
}

export interface BroadcastEmailData {
  restaurantName: string;
  firstName: string;
  subject: string;
  /**
   * Composed by the restaurant, as **plain text**. Escaped and split on blank
   * lines into paragraphs — never interpolated as markup. Accepting HTML here
   * would mean an owner's typo could break every client's rendering, and a
   * compromised owner account could put arbitrary markup in mail that carries
   * our sending reputation.
   */
  body: string;
  unsubscribeUrl: string;
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absent for an announcement, which carries no offer. */
  offer?: BroadcastOffer;
}

/** Blank-line-separated plain text to escaped paragraphs. */
function paragraphs(body: string, style: string): string {
  return body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    // A single newline inside a paragraph is a line break the writer typed and
    // expects to keep — an address, a list of times.
    .map((block) => `<p style="${style}">${escapeHtml(block).replaceAll('\n', '<br />')}</p>`)
    .join('\n');
}

/**
 * A composed send to a restaurant's VIP list (functional spec §4).
 *
 * One function for both shapes, because the difference really is one branch:
 * an offer drop carries a code, an expiry and a link to the hosted offer page;
 * an announcement is the same message without them. Everything else — the
 * shell, the sender identity, the unsubscribe footer — is identical, and the
 * compliance footer is not optional on either.
 */
export function broadcastEmail(data: BroadcastEmailData): EmailMessage {
  const bodyStyle = 'font-size:15px;line-height:1.6;margin:0 0 12px;';
  const offerHtml = data.offer
    ? `
<p style="font-size:17px;font-weight:600;line-height:1.5;margin:20px 0 0;color:#1c1917;">${escapeHtml(data.offer.description)}</p>
${codeBlock(data.offer.code)}
<p style="font-size:14px;line-height:1.6;margin:0;color:#57534e;">Valid until <strong>${formatOfferDate(data.offer.expiresAt, data.offer.timeZone)}</strong>. Show it to a member of staff on your next visit.</p>
${button(data.offer.url, 'View your offer')}`
    : '';

  const html = emailShell({
    brandName: data.restaurantName,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    // The subject is the writer's own words and already says what this is.
    preheader: data.subject,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 16px;color:#1c1917;">Hi ${escapeHtml(data.firstName)},</h1>
${paragraphs(data.body, bodyStyle)}${offerHtml}`
  });

  const offerText = data.offer
    ? `

${data.offer.description}

Your offer code: ${data.offer.code}
View your offer: ${data.offer.url}

Valid until ${formatOfferDate(data.offer.expiresAt, data.offer.timeZone)}.`
    : '';

  const text = `Hi ${data.firstName},

${data.body.trim()}${offerText}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;

  return {
    subject: data.subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
