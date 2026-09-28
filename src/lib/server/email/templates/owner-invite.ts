import type { EmailMessage } from '../resend';
import { button, platformShell, escapeHtml, heading, note, paragraph } from './layout';
import { CONTACT_EMAIL } from '$lib/constants';
import { firstName } from '$lib/guest-name';

export interface OwnerInviteData {
  name: string;
  restaurantName: string;
  loginUrl: string;
}

// Sent when a CustomersFly admin adds a restaurant owner. There is no token in
// this link and nothing to accept: the account already exists, and signing in
// means requesting a code at /login. So a forwarded invite grants nothing —
// only someone who can read the owner's inbox can actually get in.
// EMAIL_FROM is send-only, so replies go to CONTACT_EMAIL, a person's inbox.
export function ownerInviteEmail(data: OwnerInviteData): EmailMessage {
  const subject = `Your ${data.restaurantName} dashboard is ready`;
  const title = `Welcome, ${firstName(data.name)}`;
  const lead = (name: string) =>
    `Your CustomersFly dashboard for ${name} is set up and ready. It shows your VIP signups, the guests using their ordering links, and the reviews you’ve picked up along the way.`;
  const how =
    'There’s no password to set. Enter your email on the sign-in page and we’ll send you a six-digit code.';
  const questions = 'Questions? Reply to this email.';
  const html = platformShell({
    subject,
    // The login link is built on the request origin, which serves the font too.
    origin: new URL(data.loginUrl).origin,
    preheader: `Sign in to see how the ${data.restaurantName} VIP club is doing`,
    contentHtml: `
${heading(title)}
${paragraph(lead(`<strong>${escapeHtml(data.restaurantName)}</strong>`))}
${paragraph(how, { margin: '0' })}
${button(data.loginUrl, 'Sign in to your dashboard')}
${note(questions)}`
  });
  const text = `${title}

${lead(data.restaurantName)}

${how}

Sign in: ${data.loginUrl}

${questions}`;
  return { subject, html, text, replyTo: CONTACT_EMAIL };
}
