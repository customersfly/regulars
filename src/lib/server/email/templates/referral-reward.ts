import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import {
  button,
  emailInk,
  emailShell,
  escapeHtml,
  heading,
  offerTicket,
  paragraph,
  textFooter
} from './layout';
import { offerCta, offerTextLines } from './welcome-offer';

export interface ReferralRewardData {
  restaurantName: string;
  name: string;
  /** The friend whose visit earned this, as they typed their name. Empty reads as "A friend". */
  friendName: string;
  offerDescription: string;
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
  /** `restaurant.redemption`, as the column's string. */
  redemption?: string;
  unsubscribeUrl: string;
  contactEmail?: string;
  /** For the compliance footer. */
  postalAddress?: string;
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/** The referral reward: sent when a friend the guest invited uses their welcome gift. */
export function referralRewardEmail(data: ReferralRewardData): EmailMessage {
  const cta = offerCta(data.redemption, data.promoCode, 'reward');
  const ink = emailInk(data.accent);
  const friend = firstName(data.friendName) || 'A friend you invited';
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `${friend} used their welcome gift. Here is yours.`,
    contentHtml: `
${heading(`Thank you, ${firstName(data.name)}!`)}
${paragraph(`${escapeHtml(friend)} joined the ${escapeHtml(data.restaurantName)} VIP list with your link and used their welcome gift. Here is something from us to say thanks.`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode }, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`
  });

  const text = `Thank you, ${firstName(data.name)}!

${friend} joined the ${data.restaurantName} VIP list with your link and used their welcome gift. Here is something from us to say thanks.

${data.offerDescription}

${offerTextLines(data, 'reward')}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;

  return {
    subject: `Your thank-you from ${data.restaurantName}`,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
