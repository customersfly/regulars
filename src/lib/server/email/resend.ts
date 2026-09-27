import { env } from '$env/dynamic/private';

export interface EmailMessage {
  subject: string;
  html: string;
  text: string;
  /** Adds a List-Unsubscribe header, never the one-click Post variant (docs/decisions.md). */
  listUnsubscribeUrl?: string;
  /** Display name for the From header; the address always comes from EMAIL_FROM. */
  fromName?: string;
  /** EMAIL_FROM is send-only, so guest mail replies to the restaurant. */
  replyTo?: string;
}

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
  /** Resend declined on our limits: nothing was sent, so the send is still owed. */
  rateLimited?: boolean;
  /** Resend was never reached: no credentials. */
  skipped?: boolean;
}

/**
 * Whether a send can be attempted. Checked before a claim: a deploy missing the
 * key would otherwise claim every due offer and mark it failed.
 */
export function isEmailConfigured(): boolean {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/** Error names for Resend declining on our limits rather than on the message. */
const DECLINED_BY_OUR_LIMITS = new Set([
  'rate_limit_exceeded',
  'daily_quota_exceeded',
  'monthly_quota_exceeded'
]);

/** Same as `twilio.ts`; generous, since a cut-short send is a `failed` row for mail that may arrive. */
const TIMEOUT_MS = 8_000;

/** "someone@example.com" -> "som***@example.com": enough to debug a bounce without logging PII. */
function redactEmail(to: string): string {
  const at = to.lastIndexOf('@');
  if (at <= 0) return `${to.slice(0, 3)}***`;
  return `${to.slice(0, Math.min(3, at))}***${to.slice(at)}`;
}

/** Sends from EMAIL_FROM to one address or several (all in the To line). Never throws. */
export async function sendEmail(to: string | string[], message: EmailMessage): Promise<SendResult> {
  if (!isEmailConfigured()) {
    console.error('email: RESEND_API_KEY or EMAIL_FROM is not set, skipping send');
    return { ok: false, error: 'Email is not configured', skipped: true };
  }
  const redacted = (Array.isArray(to) ? to : [to]).map(redactEmail).join(', ');

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        // JSON.stringify quotes the name as an RFC 5322 quoted-string.
        from: `${JSON.stringify(message.fromName ?? 'CustomersFly')} <${env.EMAIL_FROM}>`,
        to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        reply_to: message.replyTo,
        headers: message.listUnsubscribeUrl
          ? { 'List-Unsubscribe': `<${message.listUnsubscribeUrl}>` }
          : undefined
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });

    const payload = (await response.json().catch(() => null)) as {
      id?: string;
      name?: string;
      message?: string;
    } | null;

    if (!response.ok || !payload?.id) {
      const name = payload?.name ?? `HTTP ${response.status}`;
      const error = payload?.message ?? name;
      console.error(`email: send to ${redacted} failed: ${name}: ${error}`);
      return { ok: false, error, rateLimited: DECLINED_BY_OUR_LIMITS.has(name) };
    }
    // Resend's message id, recorded on the ledger row; webhooks correlate on it.
    return { ok: true, id: payload.id };
  } catch (e) {
    // A timeout included: the POST may have been accepted, so it is never
    // `rateLimited`, which would release the claim and mail the guest twice.
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`email: send to ${redacted} threw: ${detail}`);
    return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
  }
}
