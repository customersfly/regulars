import { segments, septets } from '$lib/sms';
import type { SmsMessage } from '../twilio';

/**
 * A template's finished text. Warns when it runs past one segment, in
 * production too: every extra segment is billed.
 */
export function textMessage(label: string, body: string): SmsMessage {
  const parts = segments(body);
  if (parts > 1) console.warn(`sms: ${label} is ${parts} segments (${septets(body)} septets)`);
  return { body };
}
