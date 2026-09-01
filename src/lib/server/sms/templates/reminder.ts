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
 * The reminder text: the same offer, code and link as the reminder email, four
 * days on and still unclicked.
 *
 * Assembled against a septet budget rather than written as a fixed string, for
 * the reason the welcome text is: the offer URL is ~61 characters in production
 * and ~96 on a preview, so a layout that fits one segment locally silently
 * becomes two in CI. The description is what gives way — the email carries it
 * in full, and the link is right there.
 */
export function reminderSms(data: ReminderSmsData): SmsMessage {
  // The code, the link and the STOP notice are the parts with no shorter form:
  // a trimmed code is wrong and a trimmed URL is dead. Everything else is
  // measured against what they leave.
  const tail = `${offerTail(data.offerUrl, data.promoCode)} ${STOP_NOTICE}`;
  const lead = brandLead(data.restaurantName);

  let room = SMS_LIMIT - septets(`${lead} ${tail}`);

  // The nudge is what makes this a reminder rather than a second welcome text,
  // so it is the last thing dropped — but it *is* droppable. A preview
  // deployment's offer URL is ~35 septets longer than production's, which is
  // enough on its own to leave no room for a sentence.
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
