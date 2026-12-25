import { logoUrl, offerUrl, referralUrl, reviewUrl, unsubscribeUrl } from '#lib/guest-links.js';
import { smsOfferText } from '#lib/offer-text.js';
import { offerDoors } from '#lib/redemption.js';
import { segments } from '#lib/sms.js';
import type { Customer, Restaurant } from '#lib/server/db/schema.js';
import {
  birthdayEmail,
  broadcastEmail,
  referralInviteEmail,
  referralRewardEmail,
  reminderEmail,
  reviewRequestEmail,
  welcomeOfferEmail,
} from '#lib/server/email/templates/guest.js';
import type { GuestEmail, Letterhead } from '#lib/server/email/templates/layout.js';
import {
  birthdaySms,
  broadcastSms,
  referralInviteSms,
  referralRewardSms,
  reminderSms,
  reviewRequestSms,
  welcomeOfferSms,
} from '#lib/server/sms/templates.js';

/**
 * Every guest message, on both channels, in one place: the send, "Send again", the owner's
 * preview and the demo all compose through here, so a message cannot read one way when sent
 * and another when previewed. Inputs are plain data; nothing here touches the database.
 */

/** One gift as issued: an `offer_item` snapshot. `orderingUrl` is carried, never printed. */
export interface Gift {
  description: string;
  promoCode: string | null;
  orderingUrl?: string | null;
}

/** What a message is about, named like the `message.kind` that records it. */
export type GuestMessage =
  /** The gifts still open to the guest: their pick alone once they have one. */
  | { kind: 'welcome'; token: string; gifts: Gift[] }
  | { kind: 'reminder'; token: string; gifts: Gift[] }
  | { kind: 'birthday'; token: string; gift: Gift }
  /** Needs the restaurant's `googleReviewUrl`; the caller proves it is set. */
  | { kind: 'review-request'; token: string }
  /** The reward reads as it stands today: an invite promises, it does not snapshot. */
  | { kind: 'referral-invite'; referralCode: string; reward: string; cap: number }
  /** `friendName` is empty when the friend has since left the list. */
  | { kind: 'referral-reward'; token: string; gift: Gift; friendName: string }
  /** `offer` is null for an announcement. */
  | {
      kind: 'broadcast';
      copy: { subject: string; body: string; smsBody: string };
      offer: { token: string; gift: Gift } | null;
    };

/** A referral programme's `reward_cap` when the column is null. */
export const DEFAULT_REWARD_CAP = 5;

/** The restaurant a message comes from. A `restaurant` row satisfies it. */
export type Sender = Pick<
  Restaurant,
  | 'name'
  | 'slug'
  | 'logoKey'
  | 'accent'
  | 'contactEmail'
  | 'address'
  | 'redemption'
  | 'orderingUrl'
  | 'orderingPhone'
  | 'googleReviewUrl'
>;

/** The guest it goes to. A `customer` row satisfies it. */
export type Recipient = Pick<Customer, 'name' | 'unsubscribeToken'>;

/** Rendered lazily, so a sender builds only the channel it claimed. */
export interface Composed {
  email(): GuestEmail;
  /** The text's body. */
  sms(): string;
}

/** What every guest email carries about the restaurant, the resubscribe confirmation too. */
export function letterhead(from: Sender, origin: string): Omit<Letterhead, 'unsubscribeUrl'> {
  return {
    origin,
    restaurantName: from.name,
    logoUrl: logoUrl(origin, from),
    accent: from.accent,
    contactEmail: from.contactEmail,
    postalAddress: from.address,
  };
}

/**
 * A message ready to render on either channel. `origin` is the public origin the links point
 * at (the request's).
 */
export function compose(
  message: GuestMessage,
  from: Sender,
  to: Recipient,
  origin: string,
): Composed {
  const head = {
    ...letterhead(from, origin),
    name: to.name,
    unsubscribeUrl: unsubscribeUrl(origin, to.unsubscribeToken),
  };
  const restaurantName = from.name;
  const doors = offerDoors(from);

  switch (message.kind) {
    case 'welcome':
    case 'reminder': {
      const url = offerUrl(origin, message.token);
      const offer = { gifts: message.gifts, offerUrl: url, doors };
      const welcome = message.kind === 'welcome';
      return {
        email: () => (welcome ? welcomeOfferEmail : reminderEmail)({ ...head, ...offer }),
        // Several gifts carry no code in a text: see `smsOfferText`.
        sms: () =>
          (welcome ? welcomeOfferSms : reminderSms)({
            restaurantName,
            ...smsOfferText(message.gifts),
            offerUrl: url,
          }),
      };
    }

    case 'birthday': {
      const offer = { gift: message.gift, offerUrl: offerUrl(origin, message.token), doors };
      return {
        email: () => birthdayEmail({ ...head, ...offer }),
        sms: () => birthdaySms({ restaurantName, name: to.name, ...smsGift(offer) }),
      };
    }

    case 'review-request':
      return {
        // The email carries Google's own URL; the text the short redirect, which fits.
        email: () => reviewRequestEmail({ ...head, reviewUrl: from.googleReviewUrl ?? '' }),
        sms: () =>
          reviewRequestSms({ restaurantName, reviewUrl: reviewUrl(origin, message.token) }),
      };

    case 'referral-invite': {
      const link = referralUrl(origin, message.referralCode);
      const { reward, cap } = message;
      return {
        email: () => referralInviteEmail({ ...head, referralUrl: link, reward, cap }),
        sms: () => referralInviteSms({ restaurantName, reward, referralUrl: link }),
      };
    }

    case 'referral-reward': {
      const offer = { gift: message.gift, offerUrl: offerUrl(origin, message.token), doors };
      const { friendName } = message;
      return {
        email: () => referralRewardEmail({ ...head, ...offer, friendName }),
        sms: () => referralRewardSms({ restaurantName, friendName, ...smsGift(offer) }),
      };
    }

    case 'broadcast': {
      const { copy } = message;
      const offer = message.offer && {
        gift: message.offer.gift,
        offerUrl: offerUrl(origin, message.offer.token),
        doors,
      };
      return {
        email: () =>
          broadcastEmail({
            ...head,
            subject: copy.subject,
            body: copy.body,
            offer: offer ?? undefined,
          }),
        sms: () =>
          broadcastSms({
            restaurantName,
            body: copy.smsBody,
            offer: offer ? { promoCode: offer.gift.promoCode, url: offer.offerUrl } : undefined,
          }),
      };
    }
  }
}

const smsGift = (offer: { gift: Gift; offerUrl: string }) => ({
  offerDescription: offer.gift.description,
  promoCode: offer.gift.promoCode,
  offerUrl: offer.offerUrl,
});

/** One message as a guest would get it, for the demo and the campaign pages. */
export interface Preview {
  email: { subject: string; html: string; text: string };
  /** Null when the message does not text. */
  sms: { body: string; segments: number } | null;
}

/** The stand-in guest of every preview, named because some messages greet by name. */
export const SAMPLE_GUEST: Recipient = { name: 'Sofia', unsubscribeToken: 'sample' };

/** Renders `message` exactly as the send would, to `to` (the sample guest by default). */
export function previewMessage(
  message: GuestMessage,
  from: Sender,
  origin: string,
  opts: { texts?: boolean; to?: Recipient } = {},
): Preview {
  const composed = compose(message, from, opts.to ?? SAMPLE_GUEST, origin);
  const { subject, html, text } = composed.email();
  const body = opts.texts === false ? null : composed.sms();
  return {
    email: { subject, html, text },
    sms: body === null ? null : { body, segments: segments(body) },
  };
}
