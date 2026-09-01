import type { EmailMessage } from '../resend';
import {
  button,
  emailShell,
  escapeHtml,
  heading,
  offerTicket,
  paragraph,
  textFooter
} from './layout';
import { offerTextLines, type OfferEmailData } from './welcome-offer';
import { firstName } from '$lib/guest-name';

// Sent 4 days after an offer goes out, if its link is still unclicked.
// In the demo this is only previewed on-screen, never actually sent.
//
// The copy is deliberately offer-agnostic: the welcome and birthday
// automations' offers both reach this template (`STAGE_CAMPAIGN_TYPES` in
// sequence.ts), so calling it a "welcome gift" would be wrong on one of them.
// It first went agnostic when broadcasts could issue offers; broadcasts have
// since been excluded from follow-ups entirely (decisions.md §30), but the
// birthday reminder keeps the requirement alive.
export function reminderEmail(data: OfferEmailData): EmailMessage {
  const subject = `Your ${data.restaurantName} gift is still waiting`;
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Don't forget: ${data.offerDescription}`,
    contentHtml: `
${heading(`Still saving it for you, ${firstName(data.name)}`)}
${paragraph(`Just a friendly reminder — your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode })}
${paragraph(
  data.promoCode
    ? 'Use the link below to order and enter the code at checkout.'
    : 'Use the link below to order — your gift comes with it.',
  { muted: true }
)}
${button(data.offerUrl, 'Order now')}`
  });
  const text = `Still saving it for you, ${firstName(data.name)}.

Your gift from ${data.restaurantName} hasn't been used yet:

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
