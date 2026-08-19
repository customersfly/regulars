import type { EmailMessage } from '../resend';
import { button, emailShell, escapeHtml, heading, note, paragraph } from './layout';

export interface OwnerInviteData {
  firstName: string;
  restaurantName: string;
  loginUrl: string;
}

// Sent when a CustomersFly admin adds a restaurant owner. There is no token in
// this link and nothing to accept: the account already exists, and signing in
// means requesting a code at /login. So a forwarded invite grants nothing —
// only someone who can read the owner's inbox can actually get in.
export function ownerInviteEmail(data: OwnerInviteData): EmailMessage {
  const subject = `Your ${data.restaurantName} dashboard is ready`;
  const html = emailShell({
    brandName: 'CustomersFly',
    platform: true,
    preheader: `Sign in to see how the ${data.restaurantName} VIP club is doing`,
    contentHtml: `
${heading(`Welcome, ${data.firstName}!`)}
${paragraph(`Your CustomersFly dashboard for <strong>${escapeHtml(data.restaurantName)}</strong> is set up and ready. It shows your VIP signups, offers redeemed, repeat visits, and the reviews you've picked up along the way.`)}
${paragraph("There's no password to set. Enter your email on the sign-in page and we'll send you a six-digit code.", { margin: '0' })}
${button(data.loginUrl, 'Sign in to your dashboard')}
${note('Questions about anything? Just reply to this email.')}`
  });
  const text = `Welcome, ${data.firstName}!

Your CustomersFly dashboard for ${data.restaurantName} is set up and ready. It shows your VIP signups, offers redeemed, repeat visits, and the reviews you've picked up along the way.

There's no password to set. Enter your email on the sign-in page and we'll send you a six-digit code.

Sign in: ${data.loginUrl}

Questions about anything? Just reply to this email.`;
  return { subject, html, text };
}
