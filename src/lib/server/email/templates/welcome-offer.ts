import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import { joinOffers, type OfferLike } from '$lib/offer-text';
import { parseRedemption, redeemsInStore, redeemsOnline } from '$lib/redemption';
import {
  button,
  emailInk,
  emailShell,
  escapeHtml,
  heading,
  note,
  offerTickets,
  paragraph,
  textFooter
} from './layout';

export interface OfferEmailData {
  restaurantName: string;
  name: string;
  offerDescription: string;
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
  /** `restaurant.redemption` as the column's string; absent or unknown reads as online. */
  redemption?: string;
  unsubscribeUrl: string;
  /** Reply-To, so a guest replying reaches the restaurant rather than the send-only sender. */
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one. */
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/**
 * For the welcome and reminder templates, whose offer is a set of gifts. One
 * tracked link for the whole set: the page behind it is where each gift has its doors.
 */
export interface OfferSetEmailData extends Omit<OfferEmailData, 'offerDescription' | 'promoCode'> {
  offers: OfferLike[];
}

/**
 * What the offer button says and what the sentence over it asks, shared by the
 * four offer-bearing templates. `thing` is the template's word for the offer;
 * `count` is how many gifts the link carries, and only its plurality matters.
 */
export function offerCta(
  redemption: string | undefined,
  promoCode: string | null,
  thing = 'gift',
  count = 1
): { lead: string; button: string; textLabel: string; codeLabel: string } {
  const mode = parseRedemption(redemption) ?? 'online';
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

/** The plain-text offer block the single-gift templates share: code line (if any) + link. */
export function offerTextLines(
  data: { promoCode: string | null; offerUrl: string; redemption?: string },
  thing = 'gift'
): string {
  const cta = offerCta(data.redemption, data.promoCode, thing);
  return `${data.promoCode ? `${cta.codeLabel}: ${data.promoCode}\n` : ''}${cta.textLabel}: ${data.offerUrl}`;
}

/** The plain-text block for a set: a line per gift with its own code, then the one link. */
export function offerSetTextLines(data: OfferSetEmailData, thing = 'gift'): string {
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, thing, data.offers.length);
  const lines = data.offers
    .map((offer) => `- ${offer.description}${offer.promoCode ? ` (code ${offer.promoCode})` : ''}`)
    .join('\n');
  return `${lines}\n\n${cta.textLabel}: ${data.offerUrl}`;
}

export function welcomeOfferEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const subject = many
    ? `Welcome to ${data.restaurantName}: pick your gift inside`
    : `Welcome to ${data.restaurantName}: your gift is inside`;
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, 'gift', data.offers.length);
  const ink = emailInk(data.accent);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: joinOffers(data.offers.map((o) => o.description)),
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, ${many ? 'pick one of these' : "here's something"} for your next order:`)}
${offerTickets(data.offers, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}
${note('See you soon!')}`
  });
  const text = `You're officially a VIP, ${firstName(data.name)}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift${many ? ', pick one of these' : ''}:

${offerSetTextLines(data)}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
