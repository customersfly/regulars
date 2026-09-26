import type { EmailMessage } from '../resend';
import { escapeHtml, guestEmail, heading, paragraph } from './layout';
import { offerSetBlock, type OfferSetEmailData } from './offer-copy';
import { firstName } from '$lib/guest-name';
import { joinOffers } from '$lib/offer-text';

// Sent four to seven days after an offer goes out, if it is still unused. The
// copy is offer-agnostic: welcome, birthday and referral-reward offers all reach
// it, so "welcome gift" would be wrong on two of them. It lists every gift; a
// guest who has picked one is engaged and never reminded.
export function reminderEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const offers = offerSetBlock(data);
  return guestEmail(data, {
    subject: many
      ? `Your ${data.restaurantName} gift is still waiting: pick one`
      : `Your ${data.restaurantName} gift is still waiting`,
    preheader: `Don't forget: ${joinOffers(data.offers.map((o) => o.description))}`,
    contentHtml: `
${heading(`Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}`)}
${paragraph(many ? `Just a friendly reminder: you haven't picked your gift from ${escapeHtml(data.restaurantName)} yet:` : `Just a friendly reminder: your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:`)}
${offers.html}`,
    text: `Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}.

${many ? `You haven't picked your gift from ${data.restaurantName} yet:` : `Your gift from ${data.restaurantName} hasn't been used yet:`}

${offers.text}`
  });
}
