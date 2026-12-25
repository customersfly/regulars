import { EMAIL_FROM, RESEND_API_KEY, SEND_ONLY_TO } from '$app/env/private';
import { Resend } from 'resend';
import { brand } from '#lib/brand.js';
import { printEmail } from '#lib/server/console-transport.js';
import { scrub } from '#lib/server/error-code.js';

export interface Email {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  /** The display name on the From line; the address is always EMAIL_FROM. */
  fromName?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
  /** Resend sends a repeated key once, so a retried call cannot mail twice. */
  idempotencyKey?: string;
}

/**
 * What became of a send. `throttled` means Resend refused on our account's limits and nothing
 * was sent, so the recipient is still owed it. `unconfigured` means no provider was called.
 */
export type EmailOutcome =
  | { status: 'sent'; id: string }
  | { status: 'throttled'; error: string }
  | { status: 'unconfigured' }
  | { status: 'failed'; error: string };

const THROTTLES = new Set([
  'rate_limit_exceeded',
  'daily_quota_exceeded',
  'monthly_quota_exceeded',
]);

// Generous: a send cut short is reported failed though the mail may well arrive.
const TIMEOUT_MS = 8_000;

const hasResend = () => Boolean(RESEND_API_KEY && EMAIL_FROM);

/**
 * `SEND_ONLY_TO` fences a deployment that holds addresses it must not mail, such as a preview
 * on a copy of the database: comma-separated domains (`@example.com`) or whole addresses.
 */
function insideFence(to: string | string[]): boolean {
  const fence = SEND_ONLY_TO.toLowerCase()
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (!fence.length) return true;
  return [to].flat().every((address) => {
    const lower = address.trim().toLowerCase();
    return fence.some((entry) => (entry.startsWith('@') ? lower.endsWith(entry) : lower === entry));
  });
}

/** Whether a send can go out: through Resend, or printed by a development build. */
export function isEmailConfigured(): boolean {
  return hasResend() || import.meta.env.DEV;
}

/** Sends one email through Resend, or prints it in development without a key. Never throws. */
export async function sendEmail(email: Email): Promise<EmailOutcome> {
  // Spelled inline: a build makes `DEV` false and drops this branch and the console module.
  if (import.meta.env.DEV && !hasResend()) return printEmail(email.to, email.subject, email.text);
  if (!hasResend()) {
    console.warn('email: RESEND_API_KEY or EMAIL_FROM is not set, so nothing was sent');
    return { status: 'unconfigured' };
  }
  if (!insideFence(email.to)) {
    console.warn('email: refused, the recipient is outside SEND_ONLY_TO');
    return { status: 'failed', error: 'Not sent. This deployment only mails SEND_ONLY_TO.' };
  }
  // JSON.stringify quotes the name, so a restaurant called `A, B <c>` cannot break the header.
  const from = `${JSON.stringify(email.fromName ?? brand.name)} <${EMAIL_FROM}>`;
  try {
    const { data, error } = await new Resend(RESEND_API_KEY).emails.send(
      {
        from,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        replyTo: email.replyTo,
        headers: email.headers,
        tags: email.tags,
      },
      { idempotencyKey: email.idempotencyKey, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (error) {
      console.error(`email: refused: ${error.name}: ${scrub(error.message)}`);
      return THROTTLES.has(error.name)
        ? { status: 'throttled', error: error.message }
        : { status: 'failed', error: error.message };
    }
    return { status: 'sent', id: data.id };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`email: failed: ${scrub(message)}`);
    return { status: 'failed', error: message };
  }
}
