/**
 * The arguments the two referral messages are built from, in one place, shared
 * by the hourly job, the admin retry and the owner's preview. The invite asks a
 * guest to share their `/r/{code}` link; the reward tells them a friend came in
 * and carries an ordinary `/go/{token}` offer. Two functions each so callers
 * build lazily, after claiming the channel.
 */
import type { EmailMessage } from './email/resend';
import { referralInviteEmail } from './email/templates/referral-invite';
import { referralRewardEmail } from './email/templates/referral-reward';
import { logoUrl } from './logos';
import { referralUrl } from './referrals';
import type { SmsMessage } from './sms/twilio';
import { referralInviteSms } from './sms/templates/referral-invite';
import { referralRewardSms } from './sms/templates/referral-reward';

/** What every guest-facing message needs to know about the restaurant and the guest. */
interface GuestMessageContext {
  restaurantName: string;
  name: string;
  unsubscribeToken: string;
  contactEmail: string | null;
  postalAddress: string | null;
  /** `restaurant.slug` and `.logoKey`: the email's `<img>` is `/{slug}/logo`, when there is one. */
  slug: string;
  logoKey: string | null;
  /** `restaurant.accent`: the ink the email is printed in. Null is the house amber. */
  accent: string | null;
  origin: string;
}

export interface ReferralInviteContext extends GuestMessageContext {
  referralCode: string;
  /** The reward's text as it stands now; the invite promises, it does not snapshot. */
  reward: string;
  cap: number;
}

export function referralInviteEmailFor(ctx: ReferralInviteContext): EmailMessage {
  return referralInviteEmail({
    restaurantName: ctx.restaurantName,
    name: ctx.name,
    referralUrl: referralUrl(ctx.origin, ctx.referralCode),
    reward: ctx.reward,
    cap: ctx.cap,
    unsubscribeUrl: `${ctx.origin}/unsubscribe?token=${ctx.unsubscribeToken}`,
    contactEmail: ctx.contactEmail ?? undefined,
    postalAddress: ctx.postalAddress ?? undefined,
    logoUrl: logoUrl(ctx.origin, ctx),
    accent: ctx.accent
  });
}

export function referralInviteSmsFor(ctx: ReferralInviteContext): SmsMessage {
  return referralInviteSms({
    restaurantName: ctx.restaurantName,
    reward: ctx.reward,
    referralUrl: referralUrl(ctx.origin, ctx.referralCode)
  });
}

export interface ReferralRewardContext extends GuestMessageContext {
  /** The friend whose visit earned the reward. Empty when they have since left the list. */
  friendName: string;
  offerDescription: string;
  promoCode: string | null;
  offerToken: string;
  /** `restaurant.redemption`, as the column's string. */
  redemption: string;
}

export function referralRewardEmailFor(ctx: ReferralRewardContext): EmailMessage {
  return referralRewardEmail({
    restaurantName: ctx.restaurantName,
    name: ctx.name,
    friendName: ctx.friendName,
    offerDescription: ctx.offerDescription,
    promoCode: ctx.promoCode,
    offerUrl: `${ctx.origin}/go/${ctx.offerToken}`,
    redemption: ctx.redemption,
    unsubscribeUrl: `${ctx.origin}/unsubscribe?token=${ctx.unsubscribeToken}`,
    contactEmail: ctx.contactEmail ?? undefined,
    postalAddress: ctx.postalAddress ?? undefined,
    logoUrl: logoUrl(ctx.origin, ctx),
    accent: ctx.accent
  });
}

export function referralRewardSmsFor(ctx: ReferralRewardContext): SmsMessage {
  return referralRewardSms({
    restaurantName: ctx.restaurantName,
    friendName: ctx.friendName,
    offerDescription: ctx.offerDescription,
    promoCode: ctx.promoCode,
    offerUrl: `${ctx.origin}/go/${ctx.offerToken}`
  });
}
