import type { EmailMessage } from '../resend';
import {
  button,
  detailRows,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  note,
  paragraph,
  type GuestLetterhead
} from './layout';
import { firstName } from '$lib/guest-name';

export interface ReferralInviteData extends GuestLetterhead {
  /** The guest's `/r/{code}` link. */
  referralUrl: string;
  /** What the guest earns, as the owner wrote it: "$5 off $15". */
  reward: string;
  /** How many rewards one guest may earn. */
  cap: number;
}

/** A ready-to-send email the guest's own mail app opens, so sharing is one tap. */
function shareLink(data: ReferralInviteData): string {
  const subject = `A welcome gift at ${data.restaurantName}`;
  const body = `I joined the ${data.restaurantName} VIP list. Join with my link and you get a welcome gift: ${data.referralUrl}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The referral invite: sent about an hour after a guest who joined at the restaurant uses their welcome gift. */
export function referralInviteEmail(data: ReferralInviteData): EmailMessage {
  const ink = emailInk(data.accent);
  const limit =
    data.cap === 1 ? 'You can earn this once.' : `You can earn this up to ${data.cap} times.`;
  return guestEmail(data, {
    subject: `Share ${data.restaurantName} with a friend`,
    preheader: `Invite a friend and get ${data.reward}`,
    contentHtml: `
${heading(`Know someone who would love ${data.restaurantName}, ${firstName(data.name)}?`)}
${paragraph(`Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you <strong>${escapeHtml(data.reward)}</strong> as a thank-you.`)}
${detailRows([['Your link', `<a href="${escapeHtml(data.referralUrl)}">${escapeHtml(data.referralUrl)}</a>`]])}
${button(shareLink(data), 'Send it to a friend', ink)}
${note(limit)}`,
    text: `Know someone who would love ${data.restaurantName}, ${firstName(data.name)}?

Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you ${data.reward} as a thank-you.

Your link: ${data.referralUrl}

${limit}`
  });
}
