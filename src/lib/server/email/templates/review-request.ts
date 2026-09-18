import type { EmailMessage } from '../resend';
import {
  button,
  emailInk,
  emailShell,
  escapeHtml,
  heading,
  note,
  paragraph,
  textFooter
} from './layout';
import { firstName } from '$lib/guest-name';

export interface ReviewRequestData {
  restaurantName: string;
  name: string;
  reviewUrl: string;
  unsubscribeUrl: string;
  /** Reply-To, so a guest who replies reaches the restaurant. */
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one — see emailShell. */
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

// Sent the moment a redemption is confirmed.
// In the demo this is only previewed on-screen, never actually sent.
export function reviewRequestEmail(data: ReviewRequestData): EmailMessage {
  const subject = `How was your visit to ${data.restaurantName}?`;
  const ink = emailInk(data.accent);
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `We'd love to hear what you thought`,
    contentHtml: `
${heading(`Thanks for coming back, ${firstName(data.name)}!`)}
${paragraph(`It was great to see you again at ${escapeHtml(data.restaurantName)}. If you enjoyed your visit, would you take 30 seconds to share it?`)}
${paragraph('A quick Google review makes a huge difference for a small independent restaurant.', { muted: true, margin: '0' })}
${button(data.reviewUrl, 'Leave a quick review', ink)}
${note('Thank you. It means a lot.')}`
  });
  const text = `Thanks for coming back, ${firstName(data.name)}!

It was great to see you again at ${data.restaurantName}. If you enjoyed your visit, would you take 30 seconds to share it? A quick Google review makes a huge difference for a small independent restaurant.

Leave a review: ${data.reviewUrl}

Thank you. It means a lot.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
