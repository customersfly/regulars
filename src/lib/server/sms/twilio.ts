import { env } from '$env/dynamic/private';

export interface SmsMessage {
  body: string;
}

export type SmsResult =
  | { ok: true; sid: string; status: string }
  // `skipped` means we never reached Twilio, so there is no delivery problem to
  // record — SMS is simply switched off (as it deliberately is on previews).
  // `rateLimited` means Twilio declined the *request* (HTTP 429 / error 20429):
  // nothing was sent or billed, and settling the recipient `failed` would drop
  // them from their run for good over a purely transient condition — callers
  // release the claim instead, exactly as the email path does for Resend 429s.
  // A timeout is deliberately NOT flagged: the POST may have been accepted
  // before the abort, so releasing that claim could text the guest twice.
  | { ok: false; error: string; code?: number; skipped?: true; rateLimited?: true };

/** Twilio's "too many requests" application error code. */
const SMS_ERROR_RATE_LIMITED = 20429;

// The recipient replied STOP. Twilio's own block list is authoritative and
// enforces this at its layer; we cache it so we stop paying for rejected calls.
export const SMS_ERROR_OPTED_OUT = 21610;

// The guest is waiting on the form response this call sits inside, so a hung
// Twilio request must not hold the page open indefinitely.
const TIMEOUT_MS = 8_000;

/**
 * Whether a send would reach Twilio at all. Callers check this *before* spending
 * rate-limit budget — that quota exists to cap real money, and previews (and
 * most local dev) deliberately run unconfigured, where burning it protects
 * nothing and just exhausts a limit no send was going to use.
 */
export function isSmsConfigured(): boolean {
  return Boolean(
    env.TWILIO_ACCOUNT_SID &&
      env.TWILIO_API_KEY_SID &&
      env.TWILIO_API_KEY_SECRET &&
      (env.TWILIO_MESSAGING_SERVICE_SID || env.TWILIO_FROM_NUMBER)
  );
}

// "+15551234567" -> "+15***4567"; enough to line a failure up against the
// Twilio console log without putting a full phone number into Cloudflare's log
// store, which the demo's 7-day purge can't reach once it's there.
function redactPhone(to: string): string {
  return to.length <= 8 ? '***' : `${to.slice(0, 3)}***${to.slice(-4)}`;
}

/**
 * Sends one SMS via Twilio's REST API. Never throws — callers treat a failed
 * send as non-fatal and keep the on-screen flow going, exactly as with email.
 * `to` must already be E.164 (see phone.ts).
 */
export async function sendSms(to: string, message: SmsMessage): Promise<SmsResult> {
  const accountSid = env.TWILIO_ACCOUNT_SID;
  const keySid = env.TWILIO_API_KEY_SID;
  const keySecret = env.TWILIO_API_KEY_SECRET;
  if (!accountSid || !keySid || !keySecret) {
    console.error('sms: TWILIO_ACCOUNT_SID or API key credentials are not set, skipping send');
    return { ok: false, error: 'SMS is not configured', skipped: true };
  }

  // A Messaging Service carries the verified sender and Twilio's own STOP/HELP
  // handling, so it is preferred. The bare From number is the fallback for
  // Twilio's test credentials, which reject MessagingServiceSid outright.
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
  // Timed because the broadcast drain's text-only batch size is derived from
  // this number and has never been measured. Resend's ~265ms was; Twilio's was
  // assumed to match, which is the assumption `BATCH_SMS_ONLY` now rests on. A
  // duration on every call — see the `finally` — is what lets the next person
  // settle that from production instead of arguing from shape.
  const startedAt = Date.now();
  try {
    // The SID in the path is the *account's*, even when authenticating with an
    // API key — the key's own SID is the Basic auth username.
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${btoa(`${keySid}:${keySecret}`)}`,
          'content-type': 'application/x-www-form-urlencoded'
        },
        // No StatusCallback here, deliberately. Receiving one means an endpoint
        // Twilio can POST to, and SvelteKit 403s form-encoded POSTs that carry
        // no Origin header — before routing, so it can't be exempted per-route,
        // and only in production, so it looks fine in dev. See docs/decisions.md
        // §1 before adding it.
        body: new URLSearchParams({ ...sender, To: to, Body: message.body }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );

    // Twilio reports application errors in the JSON body, so it is read on both
    // paths — the numeric `code` is what callers branch on. It is not always
    // present, so nothing may depend on it existing.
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
    // Accepted, not delivered. Carrier filtering (30007) and unverified-sender
    // rejection (30032) arrive after this response as delivery errors we never
    // receive, so a caller stamping "sent" on this may be recording a message
    // that was silently dropped (docs/decisions.md, "No Twilio webhooks").
    return { ok: true, sid: payload.sid, status: payload.status ?? 'unknown' };
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`sms: send to ${redacted} threw: ${detail}`);
    return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
  } finally {
    // Every exit, not just the successful one. The whole point of timing this
    // is to find out whether Twilio is fast enough for a batch of 100 to fit
    // inside the drain's deadline, and the calls that would say otherwise are
    // exactly the slow ones — a request that hits `AbortSignal.timeout` is the
    // single most informative sample there is. Logging only successes would
    // censor the tail and leave a record that could confirm the batch size but
    // never contradict it.
    console.log(`sms: call to ${redacted} took ${Date.now() - startedAt}ms`);
  }
}
