import type { EmailMessage } from '../resend';
import {
  button,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  paragraph,
  type GuestLetterhead
} from './layout';

export interface ConfirmResubscribeData extends Omit<GuestLetterhead, 'name' | 'unsubscribeUrl'> {
  /** The tokenised /resubscribe link, the only thing that can clear the opt-out. */
  resubscribeUrl: string;
}

/**
 * The one email an opted-out address may still receive. It carries no
 * unsubscribe link (the reader is already unsubscribed), which is why it is
 * excluded from the shared unsubscribe-link check in templates.spec.ts.
 */
export function confirmResubscribeEmail(data: ConfirmResubscribeData): EmailMessage {
  const ink = emailInk(data.accent);
  return guestEmail(data, {
    subject: `Confirm your subscription to ${data.restaurantName}`,
    preheader: `Confirm you'd like to rejoin the ${data.restaurantName} VIP list`,
    contentHtml: `
${heading('One quick confirmation')}
${paragraph(`You, or someone using your email address, asked to rejoin the ${escapeHtml(data.restaurantName)} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.`)}
${button(data.resubscribeUrl, 'Yes, resubscribe me', ink)}
${paragraph("If this wasn't you, just ignore this email. Nothing changes and you'll stay unsubscribed.", { muted: true, margin: '0' })}`,
    text: `One quick confirmation

You, or someone using your email address, asked to rejoin the ${data.restaurantName} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.

Confirm here: ${data.resubscribeUrl}

If this wasn't you, just ignore this email. Nothing changes and you'll stay unsubscribed.`
  });
}
