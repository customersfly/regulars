import type { OfferLike } from '$lib/offer-text';
import { redeemsInStore, redeemsOnline, modeOf } from '$lib/redemption';
import {
  button,
  emailInk,
  offerTicket,
  offerTickets,
  paragraph,
  type GuestLetterhead
} from './layout';

/**
 * How the offer-bearing templates present an offer and word its doors: the
 * tickets, the button, the sentence over it and the plain-text lines. One
 * place, so the welcome, the reminder, the birthday, the reward and a
 * broadcast offer cannot drift.
 */

/**
 * For the welcome and reminder templates, whose offer is a set of gifts. One
 * tracked link for the whole set: the page behind it is where each gift has its doors.
 */
export interface OfferSetEmailData extends GuestLetterhead {
  offers: OfferLike[];
  /** The tracked /go/{token} link. */
  offerUrl: string;
  /** `restaurant.redemption` as the column's string; absent or unknown reads as online. */
  redemption?: string;
}

/**
 * What the offer button says and what the sentence over it asks. `thing` is
 * the template's word for the offer; `count` is how many gifts the link
 * carries, and only its plurality matters.
 */
function offerCta(
  redemption: string | undefined,
  promoCode: string | null,
  thing: string,
  count = 1
): { lead: string; button: string; textLabel: string; codeLabel: string } {
  const mode = modeOf(redemption);
  const online = redeemsOnline(mode);
  const inStore = redeemsInStore(mode);
  const many = count > 1;
  if (online && inStore) {
    if (many) {
      return {
        lead: promoCode
          ? 'Tap the button below and pick one: order online with its code at checkout, or show it to staff in the restaurant.'
          : 'Tap the button below and pick one: order online, or show it to staff in the restaurant.',
        button: `Pick my ${thing}`,
        textLabel: `Pick your ${thing} here`,
        codeLabel: 'Codes at checkout or at the counter'
      };
    }
    return {
      lead: promoCode
        ? 'Tap the button below: order online with the code at checkout, or show it to staff in the restaurant.'
        : `Tap the button below: order online, or show it to staff in the restaurant. Your ${thing} comes with it.`,
      button: `Use my ${thing}`,
      textLabel: `Use your ${thing} here`,
      codeLabel: 'Code at checkout or at the counter'
    };
  }
  if (inStore) {
    return {
      lead: many
        ? 'Tap the button below on your next visit, pick one and show it to a member of staff.'
        : `Tap the button below on your next visit and show your ${thing} to a member of staff.`,
      button: many ? `Pick my ${thing}` : `Show my ${thing}`,
      textLabel: many ? `Pick your ${thing}` : `Your ${thing}`,
      codeLabel: many ? 'Codes for staff' : 'Code for staff'
    };
  }
  if (many) {
    return {
      lead: promoCode
        ? 'Use the link below to pick one and order. Enter its code at checkout.'
        : 'Use the link below to pick one and order.',
      button: `Pick my ${thing}`,
      textLabel: `Pick your ${thing} here`,
      codeLabel: 'Use codes at checkout'
    };
  }
  return {
    lead: promoCode
      ? 'Use the link below to order and enter the code at checkout.'
      : `Use the link below to order. Your ${thing} comes with it.`,
    button: 'Order now',
    textLabel: 'Order here',
    codeLabel: 'Use code at checkout'
  };
}

/** An offer block in both bodies of an email. */
export interface OfferBlock {
  html: string;
  text: string;
}

/**
 * One gift, for the templates that carry exactly one (the birthday, the reward,
 * a broadcast's offer drop): its ticket, the sentence over the button and the
 * button, and in text the gift, its code line and the link. `thing` is the
 * template's word for the offer.
 */
export function offerBlock(
  offer: {
    description: string;
    promoCode: string | null;
    offerUrl: string;
    redemption?: string;
    accent?: string | null;
  },
  thing: string
): OfferBlock {
  const cta = offerCta(offer.redemption, offer.promoCode, thing);
  const ink = emailInk(offer.accent);
  const codeLine = offer.promoCode ? `${cta.codeLabel}: ${offer.promoCode}\n` : '';
  return {
    html: `${offerTicket({ description: offer.description, promoCode: offer.promoCode }, ink)}
${paragraph(cta.lead, { muted: true })}
${button(offer.offerUrl, cta.button, ink)}`,
    text: `${offer.description}\n\n${codeLine}${cta.textLabel}: ${offer.offerUrl}`
  };
}

/**
 * A set of gifts behind one tracked link, for the welcome and the reminder: a
 * ticket each, then the one button; in text a line per gift with its own code,
 * then the link. Any gift's code asks for the code wording.
 */
export function offerSetBlock(data: OfferSetEmailData): OfferBlock {
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, 'gift', data.offers.length);
  const ink = emailInk(data.accent);
  const lines = data.offers
    .map((offer) => `- ${offer.description}${offer.promoCode ? ` (code ${offer.promoCode})` : ''}`)
    .join('\n');
  return {
    html: `${offerTickets(data.offers, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `${lines}\n\n${cta.textLabel}: ${data.offerUrl}`
  };
}
