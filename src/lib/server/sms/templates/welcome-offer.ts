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
 * The welcome text: same offer, same code, same link as the welcome email.
 * Assembled against a septet budget rather than written as a fixed string — the
 * offer URL is ~61 characters in production but ~96 on a preview deployment, so
 * a layout that fits in one segment locally can silently become two in CI.
 */
export function welcomeOfferSms(data: OfferSmsData): SmsMessage {
  const brand = clampBrand(data.restaurantName);
  // The token is base64url and the promo code is validated to A–Z/0–9/dash, so
  // both are GSM-7 by construction — folded anyway (inside `offerTail`), so the
  // guarantee lives there rather than in an assumption about validation.
  const tail = `${offerTail(data.offerUrl, data.promoCode)} ${STOP_NOTICE}`;

  // "Trattoria Sole VIP:" reads better than "Trattoria Sole:", but it is the
  // first thing to give up when a long URL leaves no room.
  const withVip = `${brand} VIP:`;
  const lead = septets(`${withVip} ${tail}`) <= SMS_LIMIT ? withVip : `${brand}:`;

  // Whatever is left over goes to the offer itself, reserving one septet for
  // the full stop that keeps it from running into the tail. The email carries
  // the full description, so dropping it entirely degrades gracefully.
  const room = SMS_LIMIT - septets(`${lead} ${tail}`) - 2;
  const trimmed = room >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room) : '';
  const description = trimmed && !/[.!?]$/.test(trimmed) ? `${trimmed}.` : trimmed;

  const body = [lead, description, tail].filter(Boolean).join(' ');
  // Warns in production too, deliberately: extra segments are billed, so the
  // one environment where an overflow costs money is the last place to go quiet
  // about it. Worker observability is on, so this reaches the logs.
  if (segments(body) > 1) {
    console.warn(`sms: welcome offer is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
