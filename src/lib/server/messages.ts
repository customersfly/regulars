import { offerUrl, referralUrl, reviewUrl, unsubscribeUrl } from '$lib/guest-links';
import { smsOfferText, type OfferLike } from '$lib/offer-text';
import type { EmailMessage } from './email/resend';
import { birthdayEmail } from './email/templates/birthday';
import { broadcastEmail } from './email/templates/broadcast';
import { referralInviteEmail } from './email/templates/referral-invite';
import { referralRewardEmail } from './email/templates/referral-reward';
import type { GuestLetterhead } from './email/templates/layout';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { logoUrl } from './logos';
import { birthdaySms } from './sms/templates/birthday';
import { broadcastSms } from './sms/templates/broadcast';
import { referralInviteSms } from './sms/templates/referral-invite';
import { referralRewardSms } from './sms/templates/referral-reward';
import { reminderSms } from './sms/templates/reminder';
import { reviewRequestSms } from './sms/templates/review-request';
import { welcomeOfferSms } from './sms/templates/welcome-offer';
import type { SmsMessage } from './sms/twilio';

/**
 * Every guest message, by type: what it needs, the links it carries and both
 * of its channels. The live send, the admin retry, the owner's preview and the
 * demo all compose through here, so a message cannot read one way when it is
 * sent and another when it is retried or previewed.
 */

export type MessageType =
  | 'welcome'
  | 'reminder'
  | 'review-request'
  | 'referral-invite'
  | 'referral-reward'
  | 'birthday'
  | 'broadcast';

/** One gift as the guest is told about it: snapshotted on the offer when it was issued. */
export type Gift = OfferLike;

/** An issued offer, as a message cites it. */
export interface OfferRef {
  token: string;
}

/** What each message type is about, beyond who sends it and to whom. */
export type Message =
  /** The gifts still open to the guest: their pick alone once they have one (`giftsToShow`). */
  | { type: 'welcome'; offer: OfferRef; gifts: Gift[] }
  | { type: 'reminder'; offer: OfferRef; gifts: Gift[] }
  | { type: 'birthday'; offer: OfferRef; gift: Gift }
  /** Asks for a Google review. Needs the sender's `googleReviewUrl`; callers prove it is set. */
  | { type: 'review-request'; offer: OfferRef }
  /** Asks the guest to share their link. The reward is read as it stands: an invite promises, it does not snapshot. */
  | { type: 'referral-invite'; referralCode: string; reward: string; cap: number }
  /** `friendName` is empty when the friend has since left the list. */
  | { type: 'referral-reward'; offer: OfferRef; gift: Gift; friendName: string }
  /** The copy is the campaign's, frozen once it starts sending. `offer` is null for an announcement. */
  | {
      type: 'broadcast';
      copy: { subject: string; body: string; smsBody: string };
      offer: (OfferRef & { gift: Gift }) | null;
    };

/** The restaurant a message comes from. A `restaurant` row satisfies it. */
export interface Sender {
  name: string;
  slug: string;
  logoKey: string | null;
  /** A `$lib/guest-accent` key: the ink the email is printed in. Null is the house amber. */
  accent: string | null;
  contactEmail: string | null;
  address: string | null;
  /** `restaurant.redemption`, which words the offer's buttons. */
  redemption: string;
  googleReviewUrl: string | null;
}

/** The guest it goes to. */
export interface Recipient {
  name: string;
  unsubscribeToken: string;
}

export interface Composed {
  email(): EmailMessage;
  sms(): SmsMessage;
}

/**
 * A message ready to render on either channel. Rendering is deferred, so a
 * sender builds only the channel it has claimed. `origin` is the public origin
 * the links point at: the request's, never `SITE_URL`.
 */
export function compose(message: Message, from: Sender, to: Recipient, origin: string): Composed {
  // What every email carries about its sender, whatever it is about.
  const letterhead: GuestLetterhead = {
    restaurantName: from.name,
    name: to.name,
    unsubscribeUrl: unsubscribeUrl(origin, to.unsubscribeToken),
    contactEmail: from.contactEmail ?? undefined,
    postalAddress: from.address ?? undefined,
    logoUrl: logoUrl(origin, from),
    accent: from.accent
  };
  const restaurantName = from.name;

  switch (message.type) {
    case 'welcome':
    case 'reminder': {
      const url = offerUrl(origin, message.offer.token);
      const email = message.type === 'welcome' ? welcomeOfferEmail : reminderEmail;
      const sms = message.type === 'welcome' ? welcomeOfferSms : reminderSms;
      return {
        email: () =>
          email({
            ...letterhead,
            offers: message.gifts,
            offerUrl: url,
            redemption: from.redemption
          }),
        // Several gifts carry no code in a text; see `smsOfferText`.
        sms: () => sms({ restaurantName, ...smsOfferText(message.gifts), offerUrl: url })
      };
    }

    case 'birthday': {
      const url = offerUrl(origin, message.offer.token);
      const gift = {
        offerDescription: message.gift.description,
        promoCode: message.gift.promoCode
      };
      return {
        email: () =>
          birthdayEmail({ ...letterhead, ...gift, offerUrl: url, redemption: from.redemption }),
        sms: () => birthdaySms({ restaurantName, name: to.name, ...gift, offerUrl: url })
      };
    }

    case 'review-request':
      return {
        // The email carries Google's own URL; the text our short redirect, which
        // fits a segment and follows an edited link in old messages.
        email: () => reviewRequestEmail({ ...letterhead, reviewUrl: from.googleReviewUrl ?? '' }),
        sms: () =>
          reviewRequestSms({ restaurantName, reviewUrl: reviewUrl(origin, message.offer.token) })
      };

    case 'referral-invite': {
      const link = referralUrl(origin, message.referralCode);
      return {
        email: () =>
          referralInviteEmail({
            ...letterhead,
            referralUrl: link,
            reward: message.reward,
            cap: message.cap
          }),
        sms: () => referralInviteSms({ restaurantName, reward: message.reward, referralUrl: link })
      };
    }

    case 'referral-reward': {
      const reward = {
        friendName: message.friendName,
        offerDescription: message.gift.description,
        promoCode: message.gift.promoCode,
        offerUrl: offerUrl(origin, message.offer.token)
      };
      return {
        email: () => referralRewardEmail({ ...letterhead, ...reward, redemption: from.redemption }),
        sms: () => referralRewardSms({ restaurantName, ...reward })
      };
    }

    case 'broadcast': {
      const { copy, offer } = message;
      const url = offer ? offerUrl(origin, offer.token) : null;
      return {
        email: () =>
          broadcastEmail({
            ...letterhead,
            subject: copy.subject,
            body: copy.body,
            offer:
              offer && url
                ? {
                    description: offer.gift.description,
                    promoCode: offer.gift.promoCode,
                    url,
                    redemption: from.redemption
                  }
                : undefined
          }),
        sms: () =>
          broadcastSms({
            restaurantName,
            body: copy.smsBody,
            offer: offer && url ? { promoCode: offer.gift.promoCode, url } : undefined
          })
      };
    }
  }
}

/**
 * Which message a ledger row carried. The stage decides first; an `initial`
 * row is its campaign's own message. Never read off `run_id`: a birthday and a
 * referral reward carry a run too.
 */
export function messageTypeOf(kind: string, campaignType: string): MessageType {
  switch (kind) {
    case 'reminder':
    case 'review-request':
    case 'referral-invite':
      return kind;
  }
  switch (campaignType) {
    case 'referral':
      return 'referral-reward';
    case 'birthday':
    case 'broadcast':
      return campaignType;
    default:
      return 'welcome';
  }
}
