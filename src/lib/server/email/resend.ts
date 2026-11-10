import { RESEND_API_KEY, EMAIL_FROM, SEND_ONLY_TO } from '$app/env/private';
import { Resend } from 'resend';

export interface EmailMessage {
  subject: string;
  html: string;
  text: string;
  // Adds a List-Unsubscribe header. Deliberately not RFC 8058 one-click; see
  // docs/decisions.md, "List-Unsubscribe".
  listUnsubscribeUrl?: string;
  // Display name for the From header; the address always comes from EMAIL_FROM.
  fromName?: string;
  // EMAIL_FROM is send-only, so guest-facing mail sets this to the restaurant's
  // contact address.
  replyTo?: string;
}

// Cached per key, so a key that changes underneath (the adapter spec changes
// it between two sends) builds a new client instead of sending with a stale one.
let client: { key: string; resend: Resend } | undefined;

// "someone@example.com" -> "som***@example.com": enough to debug a bounce
// without logging full PII, which the demo purge cannot reach in the log store.
function redactEmail(to: string): string {
  const at = to.lastIndexOf('@');
  if (at <= 0) return `${to.slice(0, 3)}***`;
  return `${to.slice(0, Math.min(3, at))}***${to.slice(at)}`;
}

/**
 * Whether a send can even be attempted. Checked before a claim: a deploy
 * missing the key would otherwise claim every due offer and mark it failed.
 */
export function isEmailConfigured(): boolean {
  return Boolean(RESEND_API_KEY && EMAIL_FROM);
}

/**
 * `SEND_ONLY_TO` fences an environment that holds addresses it must not mail:
 * a preview runs on a copy of production's guests with the live key. Set to a
 * domain (`@customersfly.com`), only that domain is mailed. The whole domain
 * is compared, so a value without its `@` matches nobody. Unset, as in
 * production, everyone is mailed.
 */
function mayReceive(to: string): boolean {
  if (!SEND_ONLY_TO) return true;
  const address = to.trim().toLowerCase();
  return address.slice(address.lastIndexOf('@')) === SEND_ONLY_TO.toLowerCase();
}

/**
 * Resend declining on our limits, not the message: nothing was sent, so the
 * recipient is still owed the mail and the caller unclaims rather than
 * settling `failed`.
 */
const DECLINED_BY_OUR_LIMITS = new Set([
  'rate_limit_exceeded',
  'daily_quota_exceeded',
  'monthly_quota_exceeded'
]);

/**
 * Bounds a send inside a request somebody is waiting on. Same figure as
 * `twilio.ts`; generous, since cutting a live send short is a `failed` row
 * for mail that may well arrive.
 */
const TIMEOUT_MS = 8_000;

/**
 * Resend's SDK takes no `AbortSignal`, so this bounds the wait, not the
 * request: the POST may still be delivered. That is why a timeout is never
 * reported `rateLimited`, which would release the claim and mail a guest twice.
 */
const TIMED_OUT = Symbol('resend-timeout');

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
  /** See DECLINED_BY_OUR_LIMITS: nothing was sent, so the send is worth retrying. */
  rateLimited?: boolean;
  /** Resend was never reached: no credentials. */
  skipped?: boolean;
}

/**
 * Sends via Resend from EMAIL_FROM. Accepts one recipient or a list (one API
 * call, all in the To line). Never throws.
 */
export async function sendEmail(to: string | string[], message: EmailMessage): Promise<SendResult> {
  if (!isEmailConfigured()) {
    console.error('email: RESEND_API_KEY or EMAIL_FROM is not set, skipping send');
    return { ok: false, error: 'Email is not configured', skipped: true };
  }
  const recipients = Array.isArray(to) ? to : [to];
  const redacted = recipients.map(redactEmail).join(', ');
  if (!recipients.every(mayReceive)) {
    console.warn(`email: send to ${redacted} refused, outside SEND_ONLY_TO`);
    // A failure, not `skipped`: the row settles with this reason on it.
    return { ok: false, error: `Not sent: this environment mails ${SEND_ONLY_TO} addresses only.` };
  }
  // JSON.stringify yields an RFC 5322 quoted-string, so restaurant names cannot
  // break the header.
  const from = `${JSON.stringify(message.fromName ?? 'CustomersFly')} <${EMAIL_FROM}>`;
  if (client?.key !== RESEND_API_KEY) {
    client = { key: RESEND_API_KEY, resend: new Resend(RESEND_API_KEY) };
  }
  const { resend } = client;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const sending = resend.emails.send({
      from,
      to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      replyTo: message.replyTo,
      // List-Unsubscribe only: List-Unsubscribe-Post makes providers POST with
      // no Origin header, which SvelteKit's CSRF check 403s. See
      // docs/decisions.md, "List-Unsubscribe".
      headers: message.listUnsubscribeUrl
        ? { 'List-Unsubscribe': `<${message.listUnsubscribeUrl}>` }
        : undefined
    });

    const outcome = await Promise.race([
      sending,
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), TIMEOUT_MS);
      })
    ]);
    if (outcome === TIMED_OUT) {
      console.error(`email: send to ${redacted} timed out after ${TIMEOUT_MS}ms`);
      // Not `rateLimited`: the request may have been accepted.
      return { ok: false, error: `Timed out after ${TIMEOUT_MS}ms` };
    }

    const { data, error } = outcome;
    if (error) {
      console.error(`email: send to ${redacted} failed: ${error.name}: ${error.message}`);
      return {
        ok: false,
        error: error.message,
        rateLimited: DECLINED_BY_OUR_LIMITS.has(error.name)
      };
    }
    // Resend's message id, recorded on the ledger row; webhooks correlate on it.
    return { ok: true, id: data?.id };
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`email: send to ${redacted} threw: ${detail}`);
    return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
  } finally {
    // Or a fast send leaves an 8-second timer holding the isolate open.
    clearTimeout(timer);
  }
}
