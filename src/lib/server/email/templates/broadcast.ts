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
import { offerTextLines } from './welcome-offer';

export interface BroadcastOffer {
  description: string;
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** The tracked /go/{token} link to the restaurant's own ordering site. */
  url: string;
}

export interface BroadcastEmailData {
  restaurantName: string;
  name: string;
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
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
  /** Absent for an announcement, which carries no offer. */
  offer?: BroadcastOffer;
}

/** Blank-line-separated plain text to escaped paragraphs. */
function paragraphs(body: string): string {
  return (
    body
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .filter(Boolean)
      // A single newline inside a paragraph is a line break the writer typed and
      // expects to keep — an address, a list of times.
      .map((block) => paragraph(escapeHtml(block).replaceAll('\n', '<br />')))
      .join('\n')
  );
}

/**
 * A composed send to a restaurant's VIP list (functional spec §4).
 *
 * One function for both shapes, because the difference really is one branch:
 * an offer drop carries the offer and a tracked link to the restaurant's
 * ordering site; an announcement is the same message without them. Everything
 * else — the shell, the sender identity, the unsubscribe footer — is
 * identical, and the compliance footer is not optional on either.
 */
export function broadcastEmail(data: BroadcastEmailData): EmailMessage {
  const offerHtml = data.offer
    ? `
${offerTicket({ description: data.offer.description, promoCode: data.offer.promoCode })}
${paragraph(
  data.offer.promoCode
    ? 'Use the link below to order and enter the code at checkout.'
    : 'Use the link below to order — your offer comes with it.',
  { muted: true }
)}
${button(data.offer.url, 'Order now')}`
    : '';

  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    // The subject is the writer's own words and already says what this is.
    preheader: data.subject,
    contentHtml: `
${heading(`Hi ${firstName(data.name)},`)}
${paragraphs(data.body)}${offerHtml}`
  });

  const offerText = data.offer
    ? `

${data.offer.description}

${offerTextLines({ promoCode: data.offer.promoCode, offerUrl: data.offer.url })}`
    : '';

  const text = `Hi ${firstName(data.name)},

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
