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

export interface BirthdaySmsData {
  restaurantName: string;
  name: string;
  offerDescription: string;
  /** The literal ordering-site promo code, when the campaign has one. */
  promoCode: string | null;
  /** The tracked /go/{token} link to the restaurant's own ordering site. */
  offerUrl: string;
}

/**
 * The birthday text.
 *
 * The one automated message that uses the guest's name (its first word), and the only one
 * where it earns its septets: "Happy birthday, Nadia" is the message, where a
 * name on a reminder would just be padding. It is still the first thing to go
 * when a long restaurant name and a long URL leave no room — a birthday wish
 * without a name beats a second segment.
 */
export function birthdaySms(data: BirthdaySmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = `${offerTail(data.offerUrl, data.promoCode)} ${STOP_NOTICE}`;

  const named = `Happy birthday, ${clamp(gsm7(firstName(data.name)), 16)}!`;
  const greeting = septets(`${lead} ${named} ${tail}`) <= SMS_LIMIT ? named : 'Happy birthday!';

  const room = SMS_LIMIT - septets(`${lead} ${greeting} ${tail}`) - 1;
  const description = room >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room) : '';

  const body = [lead, greeting, description, tail].filter(Boolean).join(' ');
  if (segments(body) > 1) {
    console.warn(`sms: birthday is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
