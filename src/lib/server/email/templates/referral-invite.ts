import type { EmailMessage } from '../resend';
import {
  button,
  detailRows,
  emailInk,
  emailShell,
  escapeHtml,
  heading,
  note,
  paragraph,
  textFooter
} from './layout';
import { firstName } from '$lib/guest-name';

export interface ReferralInviteData {
  restaurantName: string;
  name: string;
  /** The guest's `/r/{code}` link. */
  referralUrl: string;
  /** What the guest earns, as the owner wrote it: "$5 off $15". */
  reward: string;
  /** How many rewards one guest may earn. */
  cap: number;
  unsubscribeUrl: string;
  /** Reply-To, so a guest who replies reaches the restaurant. */
  contactEmail?: string;
  /** The restaurant's postal address for the compliance footer, see emailShell. */
  postalAddress?: string;
  /** Absolute URL of the restaurant's logo, if it has one, see emailShell. */
  logoUrl?: string;
  /** The restaurant's ink, a `$lib/guest-accent` key. Absent, the house amber. */
  accent?: string | null;
}

/** A ready-to-send email the guest's own mail app opens, so sharing is one tap. */
function shareLink(data: ReferralInviteData): string {
  const subject = `A welcome gift at ${data.restaurantName}`;
  const body = `I joined the ${data.restaurantName} VIP list. Join with my link and you get a welcome gift: ${data.referralUrl}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The referral invite: sent about an hour after a guest who joined at the restaurant uses their welcome gift. */
export function referralInviteEmail(data: ReferralInviteData): EmailMessage {
  const subject = `Share ${data.restaurantName} with a friend`;
  const ink = emailInk(data.accent);
  const limit =
    data.cap === 1 ? 'You can earn this once.' : `You can earn this up to ${data.cap} times.`;
  const html = emailShell({
    brandName: data.restaurantName,
    logoUrl: data.logoUrl,
    ink,
    unsubscribeUrl: data.unsubscribeUrl,
    postalAddress: data.postalAddress,
    preheader: `Invite a friend and get ${data.reward}`,
    contentHtml: `
${heading(`Know someone who would love ${data.restaurantName}, ${firstName(data.name)}?`)}
${paragraph(`Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you <strong>${escapeHtml(data.reward)}</strong> as a thank-you.`)}
${detailRows([['Your link', `<a href="${escapeHtml(data.referralUrl)}">${escapeHtml(data.referralUrl)}</a>`]])}
${button(shareLink(data), 'Send it to a friend', ink)}
${note(limit)}`
  });
  const text = `Know someone who would love ${data.restaurantName}, ${firstName(data.name)}?

Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you ${data.reward} as a thank-you.

Your link: ${data.referralUrl}

${limit}${textFooter(data.restaurantName, data.unsubscribeUrl, data.postalAddress)}`;
  return {
    subject,
    html,
    text,
    listUnsubscribeUrl: data.unsubscribeUrl,
    fromName: data.restaurantName,
    replyTo: data.contactEmail
  };
}
