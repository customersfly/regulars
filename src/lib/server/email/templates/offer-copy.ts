import type { OfferLike } from '$lib/offer-text';
import { redeemsInStore, redeemsOnline, modeOf } from '$lib/redemption';
import type { GuestLetterhead } from './layout';

/**
 * How the offer-bearing templates word an offer's doors: the button, the
 * sentence over it and the plain-text lines. One place, so the welcome, the
 * reminder, the birthday, the reward and a broadcast offer cannot drift.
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
 * What the offer button says and what the sentence over it asks, shared by
 * every offer-bearing template. `thing` is the template's word for the offer;
 * `count` is how many gifts the link carries, and only its plurality matters.
 */
export function offerCta(
  redemption: string | undefined,
  promoCode: string | null,
  thing = 'gift',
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

/** `offerCta` for a set of gifts: any gift's code asks for the code wording. */
export function offerSetCta(data: OfferSetEmailData): ReturnType<typeof offerCta> {
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  return offerCta(data.redemption, anyCode, 'gift', data.offers.length);
}

/** The plain-text offer block the single-gift templates share: code line (if any) + link. */
export function offerTextLines(
  data: { promoCode: string | null; offerUrl: string; redemption?: string },
  thing = 'gift'
): string {
  const cta = offerCta(data.redemption, data.promoCode, thing);
  return `${data.promoCode ? `${cta.codeLabel}: ${data.promoCode}\n` : ''}${cta.textLabel}: ${data.offerUrl}`;
}

/** The plain-text block for a set: a line per gift with its own code, then the one link. */
export function offerSetTextLines(data: OfferSetEmailData): string {
  const lines = data.offers
    .map((offer) => `- ${offer.description}${offer.promoCode ? ` (code ${offer.promoCode})` : ''}`)
    .join('\n');
  return `${lines}\n\n${offerSetCta(data).textLabel}: ${data.offerUrl}`;
}
