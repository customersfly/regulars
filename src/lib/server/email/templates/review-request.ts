import type { EmailMessage } from '../resend';
import {
  button,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  note,
  paragraph,
  type GuestLetterhead
} from './layout';
import { firstName } from '$lib/guest-name';

export interface ReviewRequestData extends GuestLetterhead {
  reviewUrl: string;
}

// Sent a day to three days after the guest first uses their gift. In the demo
// it is only previewed on-screen, never actually sent.
export function reviewRequestEmail(data: ReviewRequestData): EmailMessage {
  const ink = emailInk(data.accent);
  return guestEmail(data, {
    subject: `How was your visit to ${data.restaurantName}?`,
    preheader: `We'd love to hear what you thought`,
    contentHtml: `
${heading(`Thanks for coming back, ${firstName(data.name)}!`)}
${paragraph(`It was great to see you again at ${escapeHtml(data.restaurantName)}. If you enjoyed your visit, would you take 30 seconds to share it?`)}
${paragraph('A quick Google review makes a huge difference for a small independent restaurant.', { muted: true, margin: '0' })}
${button(data.reviewUrl, 'Leave a quick review', ink)}
${note('Thank you. It means a lot.')}`,
    text: `Thanks for coming back, ${firstName(data.name)}!

It was great to see you again at ${data.restaurantName}. If you enjoyed your visit, would you take 30 seconds to share it? A quick Google review makes a huge difference for a small independent restaurant.

Leave a review: ${data.reviewUrl}

Thank you. It means a lot.`
  });
}
