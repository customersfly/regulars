import type { SmsMessage } from '../twilio';
import {
  clampBrand,
  clamp,
  gsm7,
  MIN_DESCRIPTION,
  offerTail,
  segments,
  septets,
  SMS_LIMIT,
  STOP_NOTICE
} from '$lib/sms';

export interface OfferSmsData {
  restaurantName: string;
  offerDescription: string;
  /** The literal ordering-site promo code, when the campaign has one. */
  promoCode: string | null;
  /** The tracked /go/{token} link to the restaurant's own ordering site. */
  offerUrl: string;
}

/**
 * The welcome text, assembled against a septet budget rather than a fixed
 * string: the offer URL is longer on a preview deployment than in production.
 */
export function welcomeOfferSms(data: OfferSmsData): SmsMessage {
  const brand = clampBrand(data.restaurantName);
  const tail = `${offerTail(data.offerUrl, data.promoCode)} ${STOP_NOTICE}`;

  // " VIP:" is the first thing to give up when a long URL leaves no room.
  const withVip = `${brand} VIP:`;
  const lead = septets(`${withVip} ${tail}`) <= SMS_LIMIT ? withVip : `${brand}:`;

  // Whatever is left goes to the offer, reserving a septet for the full stop.
  const room = SMS_LIMIT - septets(`${lead} ${tail}`) - 2;
  const trimmed = room >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room) : '';
  const description = trimmed && !/[.!?]$/.test(trimmed) ? `${trimmed}.` : trimmed;

  const body = [lead, description, tail].filter(Boolean).join(' ');
  // Warns in production too: extra segments are billed.
  if (segments(body) > 1) {
    console.warn(`sms: welcome offer is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
