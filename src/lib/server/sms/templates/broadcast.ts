import { offerUrl } from '$lib/guest-links';
import { brandLead, clamp, gsm7, offerTail, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import type { SmsMessage } from '../twilio';
import { textMessage } from './text-message';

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

/** What follows the body: the offer's code and link on an offer drop, then STOP. */
const tailOf = (offer: BroadcastSmsData['offer']) =>
  offer ? `${offerTail(offer.url, offer.promoCode)} ${STOP_NOTICE}` : STOP_NOTICE;

/** The septets between the lead and the tail, less the two spaces separating them from the body. */
const roomBetween = (lead: string, tail: string) => SMS_LIMIT - septets(lead) - septets(tail) - 2;

/**
 * How many septets the owner's SMS body may use. The offer arm measures a
 * representative token: `generateToken` is always 32 characters, so the
 * budget is exact before any offer exists. The promo code varies per template.
 */
export function smsBodyBudget(opts: {
  restaurantName: string;
  origin: string;
  hasOffer: boolean;
  /** The selected template's promo code, when it has one. */
  promoCode?: string | null;
}): number {
  const offer = opts.hasOffer
    ? { promoCode: opts.promoCode ?? null, url: offerUrl(opts.origin, 'x'.repeat(32)) }
    : undefined;
  return roomBetween(brandLead(opts.restaurantName), tailOf(offer));
}

/** The broadcast text. The restaurant's name leads: it is the only sender identification a guest gets. */
export function broadcastSms(data: BroadcastSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = tailOf(data.offer);

  // Clamped as a last resort: the composer refused anything longer, but the
  // budget can move under a saved draft.
  const body = clamp(gsm7(data.body), Math.max(roomBetween(lead, tail), 0));

  return textMessage('broadcast', [lead, body, tail]);
}
