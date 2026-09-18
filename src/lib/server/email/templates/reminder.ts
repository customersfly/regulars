import type { EmailMessage } from '../resend';
import {
  button,
  emailInk,
  emailShell,
  escapeHtml,
  heading,
  offerTickets,
  paragraph,
  textFooter
} from './layout';
import { offerCta, offerSetTextLines, type OfferSetEmailData } from './welcome-offer';
import { firstName } from '$lib/guest-name';
import { joinOffers } from '$lib/offer-text';

// Sent 4 days after an offer goes out, if it is still unused. The copy is
// offer-agnostic: welcome and birthday offers both reach it, so "welcome gift"
// would be wrong on one. It lists every gift; a guest who has picked one is
// engaged and never reminded.
export function reminderEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const subject = many
    ? `Your ${data.restaurantName} gift is still waiting: pick one`
    : `Your ${data.restaurantName} gift is still waiting`;
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, 'gift', data.offers.length);
  const ink = emailInk(data.accent);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Don't forget: ${joinOffers(data.offers.map((o) => o.description))}`,
    contentHtml: `
${heading(`Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}`)}
${paragraph(many ? `Just a friendly reminder: you haven't picked your gift from ${escapeHtml(data.restaurantName)} yet:` : `Just a friendly reminder: your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:`)}
${offerTickets(data.offers, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`
  });
  const text = `Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}.

${many ? `You haven't picked your gift from ${data.restaurantName} yet:` : `Your gift from ${data.restaurantName} hasn't been used yet:`}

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
