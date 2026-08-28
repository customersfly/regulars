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
 * The text half of a broadcast.
 *
 * Its body is a **separate, short field** the owner writes, not the email body
 * truncated. An email body is paragraphs; one segment is 160 characters
 * including the brand, the code, the link and the STOP notice — so deriving one
 * from the other produces a text that stops mid-sentence, which reads to a guest
 * as a broken message rather than a brief one.
 *
 * The composer validates that field against `smsBodyBudget` below, using this
 * same arithmetic, so an over-long body is refused where it is typed rather than
 * clamped where it is sent.
 */

export interface BroadcastSmsData {
  restaurantName: string;
  /** The owner's SMS copy — already short, and budget-checked at compose time. */
  body: string;
  /** Present for an offer drop, absent for an announcement. */
  offer?: { promoCode: string | null; url: string };
}

/**
 * How many septets the owner's SMS body may use.
 *
 * Exported because the composer counts the same budget in the browser as the
 * owner types (`$lib/sms` is shared for exactly this). One formula, two
 * consumers — a composer that promised more room than the send has would
 * silently produce two-segment messages, billed per part.
 *
 * The offer arm measures a *representative* token rather than a real one: the
 * token is fixed-length by construction (`generateOfferToken` is 24 base64url
 * bytes = 32 characters), so the budget is exact for every offer the run will
 * mint, which is what lets the composer answer before any of them exist. The
 * promo code, though, is the *template's own* — codes vary in length between
 * templates, so the budget varies per template and the composer must re-derive
 * it when the selection changes.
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
    ? `${offerTail(`${opts.origin}/go/${'x'.repeat(32)}`, opts.promoCode)} ${STOP_NOTICE}`
    : STOP_NOTICE;
  // Two separating spaces: lead|body and body|tail.
  return SMS_LIMIT - septets(lead) - septets(tail) - 2;
}

/**
 * The broadcast text. The restaurant's name leads, always: every restaurant
 * sends from the same toll-free number, so the brand line is the only sender
 * identification the guest gets (decisions.md §23).
 */
export function broadcastSms(data: BroadcastSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = data.offer
    ? `${offerTail(data.offer.url, data.offer.promoCode)} ${STOP_NOTICE}`
    : STOP_NOTICE;

  // Clamped as a last resort rather than as the plan. The composer refused
  // anything longer, so reaching this means the budget moved under a draft that
  // was saved before it — a cut message is still better than a doubled bill.
  const room = SMS_LIMIT - septets(lead) - septets(tail) - 2;
  const body = clamp(gsm7(data.body), Math.max(room, 0));

  const message = [lead, body, tail].filter(Boolean).join(' ');
  // Warns in production too, deliberately: extra segments are billed, so the
  // one environment where an overflow costs money is the last place to go quiet
  // about it.
  if (segments(message) > 1) {
    console.warn(
      `sms: broadcast is ${segments(message)} segments (${septets(message)} septets)`
    );
  }
  return { body: message };
}
