import type { EmailMessage } from '../resend';
import { button, emailShell, escapeHtml } from './layout';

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
    preheader: `Sign in to see how the ${data.restaurantName} VIP club is doing`,
    contentHtml: `
<h1 style="font-size:22px;margin:0 0 12px;color:#1c1917;">Welcome, ${escapeHtml(data.firstName)}!</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 8px;">Your CustomersFly dashboard for <strong>${escapeHtml(data.restaurantName)}</strong> is set up and ready. It shows your VIP signups, offers redeemed, repeat visits, and the reviews you've picked up along the way.</p>
<p style="font-size:15px;line-height:1.6;margin:0;">There's no password to set. Enter your email on the sign-in page and we'll send you a six-digit code.</p>
${button(data.loginUrl, 'Sign in to your dashboard')}
<p style="font-size:13px;line-height:1.6;margin:0;color:#a8a29e;">Questions about anything? Just reply to this email.</p>`
  });
  const text = `Welcome, ${data.firstName}!

Your CustomersFly dashboard for ${data.restaurantName} is set up and ready. It shows your VIP signups, offers redeemed, repeat visits, and the reviews you've picked up along the way.

There's no password to set. Enter your email on the sign-in page and we'll send you a six-digit code.

Sign in: ${data.loginUrl}

Questions about anything? Just reply to this email.`;
  return { subject, html, text };
}
