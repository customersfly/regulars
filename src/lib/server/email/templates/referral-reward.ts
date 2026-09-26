import type { EmailMessage } from '../resend';
import { firstName } from '$lib/guest-name';
import {
  button,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  offerTicket,
  paragraph,
  type GuestLetterhead
} from './layout';
import { offerCta, offerTextLines } from './welcome-offer';

export interface ReferralRewardData extends GuestLetterhead {
  /** The friend whose visit earned this, as they typed their name. Empty reads as "A friend". */
  friendName: string;
  offerDescription: string;
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
  /** `restaurant.redemption`, as the column's string. */
  redemption?: string;
}

/** The referral reward: sent when a friend the guest invited uses their welcome gift. */
export function referralRewardEmail(data: ReferralRewardData): EmailMessage {
  const cta = offerCta(data.redemption, data.promoCode, 'reward');
  const ink = emailInk(data.accent);
  const friend = firstName(data.friendName) || 'A friend you invited';
  return guestEmail(data, {
    subject: `Your thank-you from ${data.restaurantName}`,
    preheader: `${friend} used their welcome gift. Here is yours.`,
    contentHtml: `
${heading(`Thank you, ${firstName(data.name)}!`)}
${paragraph(`${escapeHtml(friend)} joined the ${escapeHtml(data.restaurantName)} VIP list with your link and used their welcome gift. Here is something from us to say thanks.`)}
${offerTicket({ description: data.offerDescription, promoCode: data.promoCode }, ink)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `Thank you, ${firstName(data.name)}!

${friend} joined the ${data.restaurantName} VIP list with your link and used their welcome gift. Here is something from us to say thanks.

${data.offerDescription}

${offerTextLines(data, 'reward')}`
  });
}
