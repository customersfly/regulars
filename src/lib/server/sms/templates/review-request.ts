import { brandLead, gsm7, segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import type { SmsMessage } from '../twilio';

export interface ReviewRequestSmsData {
  restaurantName: string;
  /**
   * The `/review/{token}` short link, not the raw Google URL, which is
   * routinely over ninety characters and cannot be trimmed.
   */
  reviewUrl: string;
}

/** Longest first: warmth is spent when affordable and given up in steps. */
const ASKS = [
  'Thanks for coming in! Would you leave us a quick review?',
  'Thanks for coming in! Leave us a review?',
  'Leave us a review?'
];

/** The review-request text. Carries no offer code, which is what leaves room for a sentence. */
export function reviewRequestSms(data: ReviewRequestSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = `${gsm7(data.reviewUrl)} ${STOP_NOTICE}`;
  const room = SMS_LIMIT - septets(`${lead} ${tail}`) - 1;

  // The shortest is used even when it does not fit; the warning below is how that gets noticed.
  const ask = ASKS.find((a) => septets(a) <= room) ?? ASKS[ASKS.length - 1];
  const body = `${lead} ${ask} ${tail}`;

  if (segments(body) > 1) {
    console.warn(`sms: review request is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
