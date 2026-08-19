import type { EmailMessage } from '../resend';
import { formatOfferDate } from '../../time';
import {
  button,
  emailShell,
  escapeHtml,
  heading,
  offerTicket,
  paragraph,
  textFooter
} from './layout';
import type { OfferEmailData } from './welcome-offer';
import { firstName } from '$lib/guest-name';

// Sent 4 days after an offer is issued, if it is still unredeemed.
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
  const expires = formatOfferDate(data.expiresAt, data.timeZone);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Don't forget: ${data.offerDescription}`,
    contentHtml: `
${heading(`Still saving it for you, ${firstName(data.name)}`)}
${paragraph(`Just a friendly reminder — your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:`)}
${offerTicket({ description: data.offerDescription, code: data.code, expires })}
${paragraph(`Show it to a member of staff on your next visit — after <strong>${escapeHtml(expires)}</strong> it's gone.`, { muted: true })}
${button(data.offerUrl, 'View your offer')}`
  });
  const text = `Still saving it for you, ${firstName(data.name)}.

Your gift from ${data.restaurantName} hasn't been used yet:

${data.offerDescription}

Your offer code: ${data.code}
View your offer: ${data.offerUrl}

Valid until ${expires} — after that it's gone.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
