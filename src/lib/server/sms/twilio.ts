import { env } from '$env/dynamic/private';

export interface SmsMessage {
  body: string;
}

export type SmsResult =
  | { ok: true; sid: string; status: string }
  // `skipped`: we never reached Twilio. `rateLimited`: Twilio declined the
  // request, nothing sent or billed, so callers release the claim rather than
  // settle `failed`. A timeout is deliberately not flagged: the POST may have
  // been accepted, and releasing that claim could text the guest twice.
  | { ok: false; error: string; code?: number; skipped?: true; rateLimited?: true };

/** Twilio's "too many requests" application error code. */
const SMS_ERROR_RATE_LIMITED = 20429;

// The recipient replied STOP. Twilio's block list is authoritative; we cache
// it so we stop paying for rejected calls.
export const SMS_ERROR_OPTED_OUT = 21610;

// The guest is waiting on the form response this call sits inside.
const TIMEOUT_MS = 8_000;

/**
 * Whether a send would reach Twilio at all. Checked before spending rate-limit
 * budget, which caps real money; previews run unconfigured on purpose.
 */
export function isSmsConfigured(): boolean {
  return Boolean(
    env.TWILIO_ACCOUNT_SID &&
    env.TWILIO_API_KEY_SID &&
    env.TWILIO_API_KEY_SECRET &&
    (env.TWILIO_MESSAGING_SERVICE_SID || env.TWILIO_FROM_NUMBER)
  );
}

// "+15551234567" -> "+15***4567": enough to line a failure up against the
// Twilio console without putting a full number into the log store.
function redactPhone(to: string): string {
  return to.length <= 8 ? '***' : `${to.slice(0, 3)}***${to.slice(-4)}`;
}

/** Sends one SMS via Twilio's REST API. Never throws. `to` must already be E.164. */
export async function sendSms(to: string, message: SmsMessage): Promise<SmsResult> {
  const accountSid = env.TWILIO_ACCOUNT_SID;
  const keySid = env.TWILIO_API_KEY_SID;
  const keySecret = env.TWILIO_API_KEY_SECRET;
  if (!accountSid || !keySid || !keySecret) {
    console.error('sms: TWILIO_ACCOUNT_SID or API key credentials are not set, skipping send');
    return { ok: false, error: 'SMS is not configured', skipped: true };
  }

  // A Messaging Service carries the verified sender and STOP/HELP handling. The
  // bare From number is for Twilio's test credentials, which reject it.
  const sender: Record<string, string> | undefined = env.TWILIO_MESSAGING_SERVICE_SID
    ? { MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID }
    : env.TWILIO_FROM_NUMBER
      ? { From: env.TWILIO_FROM_NUMBER }
      : undefined;
  if (!sender) {
    console.error('sms: no TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM_NUMBER set, skipping send');
    return { ok: false, error: 'SMS is not configured', skipped: true };
  }

  const redacted = redactPhone(to);
  // Timed because the drain's text-only batch size rests on an unmeasured
  // assumption about Twilio's latency.
  const startedAt = Date.now();
  try {
    // The SID in the path is the account's; the API key's SID is the Basic auth username.
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${btoa(`${keySid}:${keySecret}`)}`,
          'content-type': 'application/x-www-form-urlencoded'
        },
        // No StatusCallback, deliberately: SvelteKit 403s form-encoded POSTs
        // with no Origin header. See docs/decisions.md, "No Twilio webhooks".
        body: new URLSearchParams({ ...sender, To: to, Body: message.body }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );

    // Twilio reports application errors in the JSON body; `code` is not always present.
    const payload = (await response.json().catch(() => null)) as {
      sid?: string;
      status?: string;
      message?: string;
      code?: number;
    } | null;

    if (!response.ok || !payload?.sid) {
      const detail = payload?.message ?? `HTTP ${response.status}`;
      console.error(`sms: send to ${redacted} failed: ${payload?.code ?? 'unknown'}: ${detail}`);
      if (response.status === 429 || payload?.code === SMS_ERROR_RATE_LIMITED) {
        return { ok: false, error: detail, code: payload?.code, rateLimited: true };
      }
      return { ok: false, error: detail, code: payload?.code };
    }
    // Accepted, not delivered: carrier filtering (30007) and unverified-sender
    // rejection (30032) arrive later as delivery errors we never receive.
    return { ok: true, sid: payload.sid, status: payload.status ?? 'unknown' };
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`sms: send to ${redacted} threw: ${detail}`);
    return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
  } finally {
    // Every exit, not just success: logging only successes would censor the slow tail.
    console.log(`sms: call to ${redacted} took ${Date.now() - startedAt}ms`);
  }
}
