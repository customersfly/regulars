import { brand } from '#lib/brand.js';
import { firstName } from '#lib/guest-name.js';
import type { Email } from '#lib/server/email/send.js';
import { operationalEmail } from '#lib/server/email/templates/layout.js';

/** Tells an owner they were given a restaurant. Operational, so no unsubscribe link. */
export function ownerInviteEmail(
  to: string,
  invite: { name: string; restaurantName: string; loginUrl: string },
): Email {
  return operationalEmail({
    to,
    subject: `You can now see ${invite.restaurantName} on ${brand.name}`,
    heading: `${invite.restaurantName} is ready for you`,
    preheader: 'Sign in with this address and an emailed code. There is no password.',
    paragraphs: [
      `Hi ${firstName(invite.name) || 'there'},`,
      `You have been added to ${invite.restaurantName} on ${brand.name}, where you can see who joined your guest list, which offers they used and how many came back.`,
      `Sign in at ${invite.loginUrl} with this email address. There is no password: we email you a six-digit code each time.`,
      'Questions? Reply to this email.',
    ],
    action: { href: invite.loginUrl, label: `Sign in to ${brand.name}` },
    replyTo: brand.contactEmail,
  });
}
