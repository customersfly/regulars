import type { EmailMessage } from '../resend';
import { button, emailShell, escapeHtml, textFooter } from './layout';

export interface ReviewRequestData {
  restaurantName: string;
  firstName: string;
  reviewUrl: string;
  unsubscribeUrl: string;
  /** Reply-To, so a guest who replies reaches the restaurant (spec §4). */
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer — see emailShell. */
  postalAddress?: string;
}

// Sent the day after a confirmed redemption.
// In the demo this is only previewed on-screen, never actually sent.
export function reviewRequestEmail(data: ReviewRequestData): EmailMessage {
  const subject = `How was your visit to ${data.restaurantName}?`;
  const html = emailShell({
    brandName: data.restaurantName,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `We'd love to hear what you thought`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">Thanks for coming back, ${escapeHtml(data.firstName)}!</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 8px;">It was great to see you again at ${escapeHtml(data.restaurantName)}. If you enjoyed your visit, would you take 30 seconds to share it?</p>
<p style="font-size:15px;line-height:1.6;margin:0;color:#57534e;">A quick Google review makes a huge difference for a small independent restaurant.</p>
${button(data.reviewUrl, 'Leave a quick review')}
<p style="font-size:13px;line-height:1.6;margin:0;color:#a8a29e;">Thank you — it means a lot.</p>`
  });
  const text = `Thanks for coming back, ${data.firstName}!

It was great to see you again at ${data.restaurantName}. If you enjoyed your visit, would you take 30 seconds to share it? A quick Google review makes a huge difference for a small independent restaurant.

Leave a review: ${data.reviewUrl}

Thank you — it means a lot.${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
