import type { EmailMessage } from '../resend';
import { button, emailShell, escapeHtml, heading, offerTickets, paragraph, textFooter } from './layout';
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
// It lists **every** gift on the offer, and needs no per-gift filter to do it:
// the reminder's own predicate is `unengaged()` on the offer, which is only
// true while no gift has been used at all (decisions.md §52). A guest who used
// one of three is not reminded about the other two — the offer is one grant,
// and chasing part of a grant the guest has already acted on would be a second
// unprompted message nobody asked for.
export function reminderEmail(data: OfferSetEmailData): EmailMessage {
  const many = data.offers.length > 1;
  const subject = `Your ${data.restaurantName} ${many ? 'gifts are' : 'gift is'} still waiting`;
  const anyCode = data.offers.find((o) => o.promoCode)?.promoCode ?? null;
  const cta = offerCta(data.redemption, anyCode, 'gift', data.offers.length);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Don't forget: ${joinOffers(data.offers.map((o) => o.description))}`,
    contentHtml: `
${heading(`Still saving ${many ? 'them' : 'it'} for you, ${firstName(data.name)}`)}
${paragraph(`Just a friendly reminder — your ${many ? 'gifts' : 'gift'} from ${escapeHtml(data.restaurantName)} ${many ? "haven't" : "hasn't"} been used yet:`)}
${offerTickets(data.offers)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button)}`
  });
  const text = `Still saving ${many ? 'them' : 'it'} for you, ${firstName(data.name)}.

Your ${many ? 'gifts' : 'gift'} from ${data.restaurantName} ${many ? "haven't" : "hasn't"} been used yet:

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
