import { env } from '$env/dynamic/private';
import { Resend } from 'resend';

export interface EmailMessage {
  subject: string;
  html: string;
  text: string;
  // When set, adds RFC 8058 one-click unsubscribe headers pointing at this URL.
  listUnsubscribeUrl?: string;
  // Display name for the From header (e.g. the restaurant's name — the sender
  // the guest actually recognizes). Defaults to "CustomersFly" for internal
  // mail. The address always comes from EMAIL_FROM.
  fromName?: string;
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
 * Sends an email via Resend using the configured EMAIL_FROM sender. Accepts a
 * single recipient or a list (one API call, all in the To line — used for
 * internal alerts like lead notifications). Never throws — callers treat a
 * failed send as non-fatal and keep the on-screen flow going.
 */
export async function sendEmail(
  to: string | string[],
  message: EmailMessage
): Promise<{ ok: boolean; error?: string }> {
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
    const { error } = await client.emails.send({
      from,
      to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.listUnsubscribeUrl
        ? {
            'List-Unsubscribe': `<${message.listUnsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
          }
        : undefined
    });
    if (error) {
      console.error(`email: send to ${redacted} failed: ${error.name}: ${error.message}`);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`email: send to ${redacted} threw: ${detail}`);
    return { ok: false, error: e instanceof Error ? e.message : 'Unknown error' };
  }
}
