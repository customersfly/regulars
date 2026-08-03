import { clamp, gsm7, segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import type { SmsMessage } from '../twilio';

const BRAND_MAX = 24;

export interface ReviewRequestSmsData {
  restaurantName: string;
  /**
   * The `/review/{token}` short link, **not** the restaurant's raw Google URL.
   *
   * That distinction is the whole reason the route exists: a Google review URL
   * is arbitrary, routinely over ninety characters, and — unlike an offer
   * description — cannot be trimmed, because a truncated URL is a dead one. The
   * short form is a predictable length, which is what lets this message be
   * assembled against a budget at all.
   */
  reviewUrl: string;
}

/**
 * Longest first. This is the one automated text that asks the guest for
 * something rather than giving them something, and a curt version reads worse —
 * so the warmth is spent whenever it is affordable, and given up in steps
 * rather than all at once when it is not.
 */
const ASKS = [
  'Thanks for coming in! Would you leave us a quick review?',
  'Thanks for coming in! Leave us a review?',
  'Leave us a review?'
];

/**
 * The review-request text, sent the day after a redemption.
 *
 * Carries no offer code, which is what leaves room for a sentence at all.
 */
export function reviewRequestSms(data: ReviewRequestSmsData): SmsMessage {
  const lead = `${clamp(gsm7(data.restaurantName), BRAND_MAX)}:`;
  const tail = `${gsm7(data.reviewUrl)} ${STOP_NOTICE}`;
  const room = SMS_LIMIT - septets(`${lead} ${tail}`) - 1;

  // The shortest is used even when it does not fit: there is no version of this
  // message without an ask, and the warning below is how that gets noticed.
  const ask = ASKS.find((a) => septets(a) <= room) ?? ASKS[ASKS.length - 1];
  const body = `${lead} ${ask} ${tail}`;

  if (segments(body) > 1) {
    console.warn(`sms: review request is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
