import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import { joinOffers } from '$lib/offer-text';
import { escapeHtml, guestEmail, heading, note, paragraph } from './layout';
import { offerSetBlock, type OfferSetEmailData } from './offer-copy';

export function welcomeOfferEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const offers = offerSetBlock(data);
  return guestEmail(data, {
    subject: many
      ? `Welcome to ${data.restaurantName}: pick your gift inside`
      : `Welcome to ${data.restaurantName}: your gift is inside`,
    preheader: joinOffers(data.offers.map((o) => o.description)),
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, ${many ? 'pick one of these' : "here's something"} for your next order:`)}
${offers.html}
${note('See you soon!')}`,
    text: `You're officially a VIP, ${firstName(data.name)}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift${many ? ', pick one of these' : ''}:

${offers.text}`
  });
}
