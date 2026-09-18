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

export interface BroadcastOffer {
  description: string;
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** The tracked /go/{token} link — see `OfferEmailData`. */
  url: string;
  /** `restaurant.redemption`, as the column's string — see `OfferEmailData`. */
  redemption?: string;
}

export interface BroadcastEmailData {
  restaurantName: string;
  name: string;
  subject: string;
  /** Composed by the restaurant as plain text: escaped and split into paragraphs, never interpolated as markup. */
  body: string;
  unsubscribeUrl: string;
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
  /** Absent for an announcement, which carries no offer. */
  offer?: BroadcastOffer;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/** Blank-line-separated plain text to escaped paragraphs. */
function paragraphs(body: string): string {
  return (
    body
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .filter(Boolean)
      // A single newline inside a paragraph is a line break the writer typed.
      .map((block) => paragraph(escapeHtml(block).replaceAll('\n', '<br />')))
      .join('\n')
  );
}

/**
 * A composed send to a restaurant's VIP list. One function for both shapes:
 * an offer drop carries the offer and its tracked link, an announcement is the
 * same message without them.
 */
export function broadcastEmail(data: BroadcastEmailData): EmailMessage {
  const cta = data.offer ? offerCta(data.offer.redemption, data.offer.promoCode, 'offer') : null;
  const ink = emailInk(data.accent);
  const offerHtml =
    data.offer && cta
      ? `
${offerTicket({ description: data.offer.description, promoCode: data.offer.promoCode }, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offer.url, cta.button, ink)}`
      : '';

  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: data.subject,
    contentHtml: `
${heading(`Hi ${firstName(data.name)},`)}
${paragraphs(data.body)}${offerHtml}`
  });

  const offerText = data.offer
    ? `

${data.offer.description}

${offerTextLines(
  { promoCode: data.offer.promoCode, offerUrl: data.offer.url, redemption: data.offer.redemption },
  'offer'
)}`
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
