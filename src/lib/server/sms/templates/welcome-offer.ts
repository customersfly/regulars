import type { SmsMessage } from '../twilio';
import { clamp, gsm7, segments, septets, SMS_LIMIT, STOP_NOTICE } from './layout';

export interface OfferSmsData {
  restaurantName: string;
  offerDescription: string;
  code: string;
  offerUrl: string;
}

// A long restaurant name would crowd out the offer it is introducing.
const BRAND_MAX = 24;
// Below this, a description fragment reads as a glitch rather than a teaser.
const MIN_DESCRIPTION = 12;

/**
 * The welcome text: same offer, same code, same link as the welcome email.
 * Assembled against a septet budget rather than written as a fixed string — the
 * offer URL is 63 characters in production but ~98 on a preview deployment, so
 * a layout that fits in one segment locally can silently become two in CI.
 */
export function welcomeOfferSms(data: OfferSmsData): SmsMessage {
  const brand = clamp(gsm7(data.restaurantName), BRAND_MAX);
  // The code comes from our own unambiguous alphabet and the token is
  // base64url, so both are GSM-7 by construction — folded anyway, so the
  // guarantee lives here rather than in an assumption about codes.ts.
  const tail = `Code: ${gsm7(data.code)} ${gsm7(data.offerUrl)} ${STOP_NOTICE}`;

  // "Trattoria Sole VIP:" reads better than "Trattoria Sole:", but it is the
  // first thing to give up when a long URL leaves no room.
  const withVip = `${brand} VIP:`;
  const lead = septets(`${withVip} ${tail}`) <= SMS_LIMIT ? withVip : `${brand}:`;

  // Whatever is left over goes to the offer itself, reserving one septet for
  // the full stop that keeps it from running into "Code:". The offer page
  // carries the full description, so dropping it entirely degrades gracefully.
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
