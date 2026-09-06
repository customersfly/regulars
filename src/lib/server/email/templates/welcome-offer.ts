import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import { parseRedemption, redeemsInStore, redeemsOnline } from '$lib/redemption';
import {
  button,
  emailShell,
  escapeHtml,
  heading,
  note,
  offerTicket,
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
 * What the offer button says and what the sentence over it asks, in the
 * restaurant's own terms — one helper so the four offer-bearing templates
 * cannot drift on what a link does.
 *
 * `thing` is the word the template uses for the offer ("gift", "treat",
 * "offer"); the online wording is exactly what every message said before the
 * in-store door existed, so an online restaurant's mail is unchanged.
 */
export function offerCta(
  redemption: string | undefined,
  promoCode: string | null,
  thing = 'gift'
): { lead: string; button: string; textLabel: string; codeLabel: string } {
  const mode = parseRedemption(redemption) ?? 'online';
  const online = redeemsOnline(mode);
  const inStore = redeemsInStore(mode);
  if (online && inStore) {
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
      lead: `Tap the button below on your next visit and show your ${thing} to a member of staff.`,
      button: `Show my ${thing}`,
      textLabel: `Your ${thing}`,
      codeLabel: 'Code for staff'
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

/** The plain-text offer block the templates share: code line (if any) + link. */
export function offerTextLines(
  data: { promoCode: string | null; offerUrl: string; redemption?: string },
  thing = 'gift'
): string {
  const cta = offerCta(data.redemption, data.promoCode, thing);
  return `${data.promoCode ? `${cta.codeLabel}: ${data.promoCode}\n` : ''}${cta.textLabel}: ${data.offerUrl}`;
}

export function welcomeOfferEmail(data: OfferEmailData): EmailMessage {
  const subject = `Welcome to ${data.restaurantName} — your gift is inside`;
  const cta = offerCta(data.redemption, data.promoCode);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: data.offerDescription,
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, here's something for your next order:`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode })}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button)}
${note('See you soon!')}`
  });
  const text = `You're officially a VIP, ${firstName(data.name)}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift:

${data.offerDescription}

${offerTextLines(data)}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
