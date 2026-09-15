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

export interface ReminderSmsData {
  restaurantName: string;
  offerDescription: string;
  /** The literal ordering-site promo code, when the campaign has one. */
  promoCode: string | null;
  /** The tracked /go/{token} link to the restaurant's own ordering site. */
  offerUrl: string;
}

/**
 * The reminder text, assembled against a septet budget: the offer URL is ~35
 * septets longer on a preview than in production. The description gives way.
 */
export function reminderSms(data: ReminderSmsData): SmsMessage {
  // The code, the link and the STOP notice have no shorter form; everything
  // else is measured against what they leave.
  const tail = `${offerTail(data.offerUrl, data.promoCode)} ${STOP_NOTICE}`;
  const lead = brandLead(data.restaurantName);

  let room = SMS_LIMIT - septets(`${lead} ${tail}`);

  // The nudge is the last thing dropped, but it is droppable.
  const nudge = 'Your gift is still waiting.';
  const withNudge = room >= septets(nudge) + 1 ? nudge : '';
  if (withNudge) room -= septets(withNudge) + 1;

  const description =
    room - 1 >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room - 1) : '';

  const body = [lead, withNudge, description, tail].filter(Boolean).join(' ');
  if (segments(body) > 1) {
    console.warn(`sms: reminder is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
