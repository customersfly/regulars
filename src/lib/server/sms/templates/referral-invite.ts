import { brandLead, clamp, gsm7, segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import type { SmsMessage } from '../twilio';

export interface ReferralInviteSmsData {
  restaurantName: string;
  /** What the guest earns, as the owner wrote it: "$5 off $15". */
  reward: string;
  /** The guest's `/r/{code}` link. */
  referralUrl: string;
}

/** A reward longer than this is a sentence, and the ask already is one. */
const REWARD_MAX = 24;

/** Longest first, like the review request's: the promise is spent when affordable. */
const asks = (reward: string) => [
  `Share your link. When a friend uses their welcome gift, you get ${reward}:`,
  `When a friend you invite uses their gift, you get ${reward}:`,
  'Share your link with a friend and earn a reward:',
  'Refer a friend:'
];

/** The referral invite. Carries no offer of its own, which is what leaves room for the promise. */
export function referralInviteSms(data: ReferralInviteSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = `${gsm7(data.referralUrl)} ${STOP_NOTICE}`;
  const room = SMS_LIMIT - septets(`${lead} ${tail}`) - 1;

  // The shortest is used even when it does not fit; the warning below is how that gets noticed.
  const options = asks(clamp(gsm7(data.reward), REWARD_MAX));
  const ask = options.find((a) => septets(a) <= room) ?? options[options.length - 1];
  const body = `${lead} ${ask} ${tail}`;

  if (segments(body) > 1) {
    console.warn(`sms: referral invite is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
