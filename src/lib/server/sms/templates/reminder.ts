import { clamp, gsm7, segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import type { SmsMessage } from '../twilio';

// A long restaurant name would crowd out the offer it is reminding about.
const BRAND_MAX = 24;
// Below this, a description fragment reads as a glitch rather than a nudge.
const MIN_DESCRIPTION = 12;

export interface ReminderSmsData {
  restaurantName: string;
  offerDescription: string;
  code: string;
  offerUrl: string;
}

/**
 * The reminder text: the same offer, code and link as the reminder email, four
 * days on and still unredeemed.
 *
 * Assembled against a septet budget rather than written as a fixed string, for
 * the reason the welcome text is: the offer URL is 63 characters in production
 * and ~98 on a preview, so a layout that fits one segment locally silently
 * becomes two in CI. The description is what gives way — the offer page carries
 * it in full, and the link is right there.
 */
export function reminderSms(data: ReminderSmsData): SmsMessage {
  const brand = clamp(gsm7(data.restaurantName), BRAND_MAX);
  // The code, the link and the STOP notice are the parts with no shorter form:
  // a trimmed code is wrong and a trimmed URL is dead. Everything else is
  // measured against what they leave.
  const tail = `Code: ${gsm7(data.code)} ${gsm7(data.offerUrl)} ${STOP_NOTICE}`;
  const lead = `${brand}:`;

  let room = SMS_LIMIT - septets(`${lead} ${tail}`);

  // The nudge is what makes this a reminder rather than a second welcome text,
  // so it is the last thing dropped — but it *is* droppable. A preview
  // deployment's offer URL is ~35 septets longer than production's, which is
  // enough on its own to leave no room for a sentence.
  const nudge = 'Your gift is still waiting.';
  const withNudge = room >= septets(nudge) + 1 ? nudge : '';
  if (withNudge) room -= septets(withNudge) + 1;

  const description = room - 1 >= MIN_DESCRIPTION ? clamp(gsm7(data.offerDescription), room - 1) : '';

  const body = [lead, withNudge, description, tail].filter(Boolean).join(' ');
  if (segments(body) > 1) {
    console.warn(`sms: reminder is ${segments(body)} segments (${septets(body)} septets)`);
  }
  return { body };
}
