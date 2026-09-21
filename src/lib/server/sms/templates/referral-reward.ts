import {
  brandLead,
  clamp,
  gsm7,
  MIN_DESCRIPTION,
  offerTail,
  segments,
  septets,
  SMS_LIMIT,
  STOP_NOTICE
} from '$lib/sms';
import type { SmsMessage } from '../twilio';
import { firstName } from '$lib/guest-name';

export interface ReferralRewardSmsData {
  restaurantName: string;
  /** The friend whose visit earned this, as they typed their name. Empty reads as "A friend". */
  friendName: string;
  offerDescription: string;
  /** The literal ordering-site promo code, when the reward has one. */
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
}

/**
 * The reward text. The friend's first name is the message, as the guest's is
 * the birthday's, and like there it is the first thing to go when a long
 * restaurant name leaves no room. Kept short: a promo code and a full-length
 * link leave the greeting and the reward about fifty septets between them.
 */
export function referralRewardSms(data: ReferralRewardSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = `${offerTail(data.offerUrl, data.promoCode)} ${STOP_NOTICE}`;
  const friend = clamp(gsm7(firstName(data.friendName)), 16);

  // Longest first. Each leaves the description its minimum, or the next is tried.
  const greetings = [
    friend ? `${friend} used their gift. Your thank-you:` : '',
    'A friend used their gift. Thank you:',
    'Your referral reward:'
  ].filter(Boolean);
  const fits = (g: string) => SMS_LIMIT - septets(`${lead} ${g} ${tail}`) - 1 >= MIN_DESCRIPTION;
  const greeting = greetings.find(fits) ?? greetings[greetings.length - 1];

  const room = SMS_LIMIT - septets(`${lead} ${greeting} ${tail}`) - 1;
  const description = room >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room) : '';

  const body = [lead, greeting, description, tail].filter(Boolean).join(' ');
  if (segments(body) > 1) {
    console.warn(`sms: referral reward is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
