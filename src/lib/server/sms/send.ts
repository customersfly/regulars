import {
  TWILIO_ACCOUNT_SID,
  TWILIO_API_KEY_SECRET,
  TWILIO_API_KEY_SID,
  TWILIO_MESSAGING_SERVICE_SID,
} from '$app/env/private';
import { printText } from '#lib/server/console-transport.js';
import { scrub } from '#lib/server/error-code.js';

/**
 * What became of a text, in the same shape as `EmailOutcome`. `throttled`: Twilio declined on
 * its limits and nothing was billed. `opted-out`: the guest replied STOP (Twilio 21610).
 */
export type SmsOutcome =
  | { status: 'sent'; id: string }
  | { status: 'throttled'; error: string }
  | { status: 'opted-out'; error: string }
  | { status: 'unconfigured' }
  | { status: 'failed'; error: string };

const TIMEOUT_MS = 8_000;

const hasTwilio = () =>
  Boolean(
    TWILIO_ACCOUNT_SID &&
    TWILIO_API_KEY_SID &&
    TWILIO_API_KEY_SECRET &&
    TWILIO_MESSAGING_SERVICE_SID,
  );

/** Whether a text can go out: through Twilio, or printed by a development build. */
export function isSmsConfigured(): boolean {
  return hasTwilio() || import.meta.env.DEV;
}

/**
 * Sends one text through the Twilio Messaging Service, or prints it in development without
 * Twilio. `to` is E.164. Never throws.
 */
export async function sendSms(to: string, body: string): Promise<SmsOutcome> {
  // Spelled inline: a build makes `DEV` false and drops this branch and the console module.
  if (import.meta.env.DEV && !hasTwilio()) return printText(to, body);
  if (!hasTwilio()) return { status: 'unconfigured' };
  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${btoa(`${TWILIO_API_KEY_SID}:${TWILIO_API_KEY_SECRET}`)}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          MessagingServiceSid: TWILIO_MESSAGING_SERVICE_SID,
          To: to,
          Body: body,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      sid?: string;
      message?: string;
      code?: number;
    } | null;
    if (response.ok && payload?.sid) return { status: 'sent', id: payload.sid };

    const detail = payload?.message ?? `HTTP ${response.status}`;
    console.error(`sms: send failed: ${payload?.code ?? response.status}: ${scrub(detail)}`);
    // Twilio's message leaves its code out, and the failed-sends page sorts a row by the code.
    const error = payload?.code ? `${payload.code}: ${detail}` : detail;
    if (payload?.code === 21610) return { status: 'opted-out', error };
    if (response.status === 429 || payload?.code === 20429) return { status: 'throttled', error };
    return { status: 'failed', error };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`sms: send failed: ${scrub(error)}`);
    return { status: 'failed', error };
  }
}
