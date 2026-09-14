import type { EmailMessage } from '../resend';
import {
  button,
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

// Sent 4 days after an offer goes out, if its link is still unclicked.
// In the demo this is only previewed on-screen, never actually sent.
//
// The copy is deliberately offer-agnostic: the welcome and birthday
// automations' offers both reach this template (`STAGE_CAMPAIGN_TYPES` in
// sequence.ts), so calling it a "welcome gift" would be wrong on one of them.
// It first went agnostic when broadcasts could issue offers; broadcasts have
// since been excluded from follow-ups entirely (decisions.md §30), but the
// birthday reminder keeps the requirement alive.
//
// It lists **every** gift on the offer and asks the guest to pick one. It needs
// no per-gift filter to do that: the reminder's own predicate is `unengaged()`
// on the offer, and a pick is an engagement (decisions.md §52), so a guest who
// has picked is never reminded at all.
export function reminderEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const subject = many
    ? `Your ${data.restaurantName} gift is still waiting — pick one`
    : `Your ${data.restaurantName} gift is still waiting`;
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, 'gift', data.offers.length);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Don't forget: ${joinOffers(data.offers.map((o) => o.description))}`,
    contentHtml: `
${heading(`Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}`)}
${paragraph(many ? `Just a friendly reminder — you haven't picked your gift from ${escapeHtml(data.restaurantName)} yet:` : `Just a friendly reminder — your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:`)}
${offerTickets(data.offers)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button)}`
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
