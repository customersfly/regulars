import { brandLead, clamp, gsm7, MIN_DESCRIPTION, septets, SMS_LIMIT, smsTail } from '$lib/sms';
import type { SmsMessage } from '../twilio';
import { textMessage, type OfferSmsData } from './text-message';

/**
 * The reminder text, assembled against a septet budget: the offer URL is ~35
 * septets longer on a preview than in production. The description gives way.
 */
export function reminderSms(data: OfferSmsData): SmsMessage {
  const tail = smsTail(data.offerUrl, data.promoCode);
  const lead = brandLead(data.restaurantName);

  let room = SMS_LIMIT - septets(`${lead} ${tail}`);

  // The nudge is the last thing dropped, but it is droppable.
  const nudge = 'Your gift is still waiting.';
  const withNudge = room >= septets(nudge) + 1 ? nudge : '';
  if (withNudge) room -= septets(withNudge) + 1;

  const description =
    room - 1 >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room - 1) : '';

  return textMessage('reminder', [lead, withNudge, description, tail]);
}
