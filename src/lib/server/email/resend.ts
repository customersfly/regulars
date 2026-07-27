import { env } from '$env/dynamic/private';
import { Resend } from 'resend';

export interface EmailMessage {
  subject: string;
  html: string;
  text: string;
  // When set, adds a List-Unsubscribe header pointing at this URL, so providers
  // surface their own unsubscribe affordance. Deliberately *not* RFC 8058
  // one-click — see docs/decisions.md, "Emails carry `List-Unsubscribe` but not `List-Unsubscribe-Post`".
  listUnsubscribeUrl?: string;
  // Display name for the From header (e.g. the restaurant's name — the sender
  // the guest actually recognizes). Defaults to "CustomersFly" for internal
  // mail. The address always comes from EMAIL_FROM.
  fromName?: string;
  // Where replies go. EMAIL_FROM is send-only, so without this a guest who
  // replies to their welcome email reaches nobody; guest-facing mail sets it
  // to the restaurant's contact address. Internal mail leaves it unset.
  replyTo?: string;
}

let client: Resend | undefined;

// "someone@example.com" -> "som***@example.com"; keeps enough to debug a bounce
// (which provider, roughly which address) without logging full PII, which the
// demo's 7-day purge can't reach once it's in Cloudflare's log store.
function redactEmail(to: string): string {
  const at = to.lastIndexOf('@');
  if (at <= 0) return `${to.slice(0, 3)}***`;
  return `${to.slice(0, Math.min(3, at))}***${to.slice(at)}`;
}

/**
 * Whether a send can even be attempted. Mirrors `isSmsConfigured()`.
 *
 * Matters most to the scheduled sequence, which claims a send before making
 * it: without checking this first, a deploy missing the key would claim every
 * due offer in the system and mark them all failed, with no automatic way back.
 */
export function isEmailConfigured(): boolean {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/**
 * Resend declining because of *our* limits rather than anything about the
 * message: the per-second rate, or a spent daily/monthly quota. Nothing was
 * sent in any of these cases, which is what makes them distinct from a
 * validation error or a bad address — the recipient is still owed their mail.
 *
 * The broadcast drain uses this to *unclaim* a recipient instead of settling
 * them `failed`, because a failed row would exclude them from the run forever.
 */
const DECLINED_BY_OUR_LIMITS = new Set([
  'rate_limit_exceeded',
  'daily_quota_exceeded',
  'monthly_quota_exceeded'
]);

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
  /** See DECLINED_BY_OUR_LIMITS: nothing was sent, so the send is worth retrying. */
  rateLimited?: boolean;
}

/**
 * Sends an email via Resend using the configured EMAIL_FROM sender. Accepts a
 * single recipient or a list (one API call, all in the To line — used for
 * internal alerts like lead notifications). Never throws — callers treat a
 * failed send as non-fatal and keep the on-screen flow going.
 */
export async function sendEmail(
  to: string | string[],
  message: EmailMessage
): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.error('email: RESEND_API_KEY or EMAIL_FROM is not set, skipping send');
    return { ok: false, error: 'Email is not configured' };
  }
  const redacted = (Array.isArray(to) ? to : [to]).map(redactEmail).join(', ');
  // EMAIL_FROM is the bare sender address; the display name is composed here.
  // JSON.stringify produces an RFC 5322 quoted-string (escapes quotes and
  // backslashes) so restaurant names can't break the header.
  const from = `${JSON.stringify(message.fromName ?? 'CustomersFly')} <${env.EMAIL_FROM}>`;
  client ??= new Resend(env.RESEND_API_KEY);
  try {
    const { data, error } = await client.emails.send({
      from,
      to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      replyTo: message.replyTo,
      // List-Unsubscribe only. Adding List-Unsubscribe-Post would make providers
      // POST the URL directly, and SvelteKit's CSRF check rejects form-encoded
      // POSTs with no Origin header before routing — so one-click would 403 in
      // production while passing in dev. Without the Post header, providers link
      // to the page instead and its own form POSTs same-origin. decisions.md, "Emails carry `List-Unsubscribe` but not `List-Unsubscribe-Post`".
      headers: message.listUnsubscribeUrl
        ? { 'List-Unsubscribe': `<${message.listUnsubscribeUrl}>` }
        : undefined
    });
    if (error) {
      console.error(`email: send to ${redacted} failed: ${error.name}: ${error.message}`);
      return {
        ok: false,
        error: error.message,
        rateLimited: DECLINED_BY_OUR_LIMITS.has(error.name)
      };
    }
    // Resend's message id: the handle for looking a send up in their console,
    // and what delivery/click webhooks correlate on. Recorded on the message
    // ledger row.
    return { ok: true, id: data?.id };
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`email: send to ${redacted} threw: ${detail}`);
    return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
  }
}
