import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import { escapeHtml, guestEmail, heading, paragraph, type GuestLetterhead } from './layout';
import { offerBlock } from './offer-copy';

export interface BroadcastOffer {
  description: string;
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  url: string;
  /** `restaurant.redemption`, as the column's string. */
  redemption?: string;
}

export interface BroadcastEmailData extends GuestLetterhead {
  subject: string;
  /** Composed by the restaurant as plain text: escaped and split into paragraphs, never interpolated as markup. */
  body: string;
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
  const offer = data.offer
    ? offerBlock({ ...data.offer, offerUrl: data.offer.url, accent: data.accent }, 'offer')
    : null;

  return guestEmail(data, {
    subject: data.subject,
    preheader: data.subject,
    contentHtml: `
${heading(`Hi ${firstName(data.name)},`)}
${paragraphs(data.body)}${offer ? `\n${offer.html}` : ''}`,
    text: `Hi ${firstName(data.name)},

${data.body.trim()}${offer ? `\n\n${offer.text}` : ''}`
  });
}
