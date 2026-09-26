import { segments, septets } from '$lib/sms';
import type { SmsMessage } from '../twilio';

/** What every text carrying an offer is built from. */
export interface OfferSmsData {
  restaurantName: string;
  offerDescription: string;
  /** The literal ordering-site promo code, when the offer has one. */
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
}

/**
 * A template's finished text: its parts in order, a space apart, leaving out
 * any that gave way to the budget (empty). Warns when it runs past one
 * segment, in production too: every extra segment is billed.
 */
export function textMessage(label: string, parts: string[]): SmsMessage {
  const body = parts.filter(Boolean).join(' ');
  const count = segments(body);
  if (count > 1) console.warn(`sms: ${label} is ${count} segments (${septets(body)} septets)`);
  return { body };
}
