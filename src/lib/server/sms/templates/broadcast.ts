import { offerUrl } from '$lib/guest-links';
import {
  brandLead,
  clamp,
  gsm7,
  offerTail,
  segments,
  septets,
  SMS_LIMIT,
  STOP_NOTICE
} from '$lib/sms';
import type { SmsMessage } from '../twilio';

/**
 * The text half of a broadcast. Its body is a separate short field the owner
 * writes, never the email body truncated, and the composer validates it
 * against `smsBodyBudget` with this same arithmetic.
 */

export interface BroadcastSmsData {
  restaurantName: string;
  /** The owner's SMS copy — already short, and budget-checked at compose time. */
  body: string;
  /** Present for an offer drop, absent for an announcement. */
  offer?: { promoCode: string | null; url: string };
}

/**
 * How many septets the owner's SMS body may use. The offer arm measures a
 * representative token: `generateOfferToken` is always 32 characters, so the
 * budget is exact before any offer exists. The promo code varies per template.
 */
export function smsBodyBudget(opts: {
  restaurantName: string;
  origin: string;
  hasOffer: boolean;
  /** The selected template's promo code, when it has one. */
  promoCode?: string | null;
}): number {
  const lead = brandLead(opts.restaurantName);
  const tail = opts.hasOffer
    ? `${offerTail(offerUrl(opts.origin, 'x'.repeat(32)), opts.promoCode)} ${STOP_NOTICE}`
    : STOP_NOTICE;
  // Two separating spaces: lead|body and body|tail.
  return SMS_LIMIT - septets(lead) - septets(tail) - 2;
}

/** The broadcast text. The restaurant's name leads: it is the only sender identification a guest gets. */
export function broadcastSms(data: BroadcastSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = data.offer
    ? `${offerTail(data.offer.url, data.offer.promoCode)} ${STOP_NOTICE}`
    : STOP_NOTICE;

  // Clamped as a last resort: the composer refused anything longer, but the
  // budget can move under a saved draft.
  const room = SMS_LIMIT - septets(lead) - septets(tail) - 2;
  const body = clamp(gsm7(data.body), Math.max(room, 0));

  const message = [lead, body, tail].filter(Boolean).join(' ');
  // Warns in production too: extra segments are billed.
  if (segments(message) > 1) {
    console.warn(`sms: broadcast is ${segments(message)} segments (${septets(message)} septets)`);
  }
  return { body: message };
}
