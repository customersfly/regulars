import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import { joinOffers, type OfferLike } from '$lib/offer-text';
import { parseRedemption, redeemsInStore, redeemsOnline } from '$lib/redemption';
import {
  button,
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
  /**
   * The tracked /go/{token} link: the ordering site for an online restaurant,
   * the hosted offer page for one with an in-store door.
   */
  offerUrl: string;
  /**
   * How this restaurant's guests use the offer — `restaurant.redemption`, as
   * the column's string. Decides the sentence over the button and the
   * button's label; absent or unknown reads as online, the wording every
   * message carried before there was an in-store door.
   */
  redemption?: string;
  unsubscribeUrl: string;
  // The restaurant's own address, so a guest replying to this email ("can I
  // book a table?") reaches them rather than the send-only sender.
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
}

/**
 * The same email, for the two templates whose offer can be a **set**.
 *
 * A welcome offer carries one gift per active welcome template, and the
 * reminder chases the same offer, so both of them list gifts (decisions.md
 * §52). The birthday present and a broadcast's attached offer are one gift each
 * and keep `OfferEmailData` — the plural type is not a widening of every
 * template, it is the shape of the two that genuinely have a set.
 *
 * One tracked link for the whole set, not one per gift: the offer is the
 * guest's single grant, and the page behind that link is where each gift has
 * its own doors.
 */
export interface OfferSetEmailData extends Omit<OfferEmailData, 'offerDescription' | 'promoCode'> {
  offers: OfferLike[];
}

/**
 * What the offer button says and what the sentence over it asks, in the
 * restaurant's own terms — one helper so the four offer-bearing templates
 * cannot drift on what a link does.
 *
 * `thing` is the word the template uses for the offer ("gift", "treat",
 * "offer"); the online wording is exactly what every message said before the
 * in-store door existed, so an online restaurant's mail is unchanged.
 *
 * `count` is how many gifts the link carries, and only its plurality matters. A
 * set of gifts is still one link and one button, so nothing about the shape
 * changes — the words just have to agree with what the guest is about to see:
 * a choice, and one gift taken from it (decisions.md §52).
 * Every single-gift caller leaves it at 1 and reads exactly as it always did.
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
          ? 'Tap the button below and pick one — order online with its code at checkout, or show it to staff in the restaurant.'
          : 'Tap the button below and pick one — order online, or show it to staff in the restaurant.',
        button: `Pick my ${thing}`,
        textLabel: `Pick your ${thing} here`,
        codeLabel: 'Codes at checkout or at the counter'
      };
    }
    return {
      lead: promoCode
        ? 'Tap the button below — order online with the code at checkout, or show it to staff in the restaurant.'
        : `Tap the button below — order online, or show it to staff in the restaurant. Your ${thing} comes with it.`,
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
        ? 'Use the link below to pick one and order — enter its code at checkout.'
        : 'Use the link below to pick one and order.',
      button: `Pick my ${thing}`,
      textLabel: `Pick your ${thing} here`,
      codeLabel: 'Use codes at checkout'
    };
  }
  return {
    lead: promoCode
      ? 'Use the link below to order and enter the code at checkout.'
      : `Use the link below to order — your ${thing} comes with it.`,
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

/**
 * The plain-text block for a set: a line per gift, then the one link.
 *
 * Each gift's code goes on its gift's own line rather than in a list of codes
 * underneath, for the reason the HTML draws a ticket each — a guest holding
 * three codes needs to know which is which, and plain text has no ticket to
 * carry the pairing for it.
 */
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
    ? `Welcome to ${data.restaurantName} — pick your gift inside`
    : `Welcome to ${data.restaurantName} — your gift is inside`;
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, 'gift', data.offers.length);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: joinOffers(data.offers.map((o) => o.description)),
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, ${many ? 'pick one of these' : "here's something"} for your next order:`)}
${offerTickets(data.offers)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button)}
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
