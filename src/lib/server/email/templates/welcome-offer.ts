import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import { joinOffers } from '$lib/offer-text';
import {
  button,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  note,
  offerTickets,
  paragraph
} from './layout';
import { offerSetCta, offerSetTextLines, type OfferSetEmailData } from './offer-copy';

export function welcomeOfferEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const cta = offerSetCta(data);
  const ink = emailInk(data.accent);
  return guestEmail(data, {
    subject: many
      ? `Welcome to ${data.restaurantName}: pick your gift inside`
      : `Welcome to ${data.restaurantName}: your gift is inside`,
    preheader: joinOffers(data.offers.map((o) => o.description)),
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, ${many ? 'pick one of these' : "here's something"} for your next order:`)}
${offerTickets(data.offers, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}
${note('See you soon!')}`,
    text: `You're officially a VIP, ${firstName(data.name)}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift${many ? ', pick one of these' : ''}:

${offerSetTextLines(data)}`
  });
}
