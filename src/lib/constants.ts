export const SITE_URL = 'https://customersfly.com';
export const SITE_NAME = 'CustomersFly';
export const TAGLINE = 'Turning first-time guests into repeat customers';

/**
 * The address the public site prints, offers to copy, and falls back to when a
 * contact-form send fails. One literal, because the page, the footer and the
 * failure message all name it and a second copy is how two of them start
 * disagreeing. It is a real mailbox a person reads — not EMAIL_FROM, which is
 * send-only.
 */
export const CONTACT_EMAIL = 'will@customersfly.com';

// Physical mailing address shown in email footers (CAN-SPAM requires one on
// every commercial message). Matches the address on the Twilio toll-free
// verification and the EIN, which is deliberate — a reviewer cross-checking the
// two should find the same one.
export const COMPANY_ADDRESS = 'CustomersFly — 38 Poplar Street, Belmont, MA 02478';

/**
 * Recipients one broadcast reaches per minute — the drain's batch size, which
 * is also how often it runs.
 *
 * Lives here rather than in `broadcast-drain.ts` because the composer quotes it
 * back to whoever is sending ("about N a minute", "about M minutes left"), and
 * a component cannot import from a module that pulls in the database. One
 * number, two readers; `BATCH` is defined from this.
 *
 * Three numbers, one per channel mix, because the pace *is* the batch size: a
 * recipient on both channels takes two provider calls where one on a single
 * channel takes one, so that run drains fewer per tick, and a status line
 * quoting the email-only figure at an email-and-text run would promise half the
 * real wait. The wall-clock arithmetic that fixes each value is on `BATCH` in
 * broadcast-drain.ts — it used to be subrequest arithmetic, against a
 * Cloudflare limit retired in February 2026.
 *
 * Text-only matches email-only for the same reason: one call, one recipient.
 * It was lower while the ceiling was subrequests, which a text spends more of.
 */
export const BROADCAST_PER_MINUTE = 100;
export const BROADCAST_PER_MINUTE_BOTH = 45;
export const BROADCAST_PER_MINUTE_TEXT_ONLY = 100;

/** The per-minute figure for a given `campaign.channels` value. */
export function broadcastPerMinute(channels: string): number {
  if (channels === 'both') return BROADCAST_PER_MINUTE_BOTH;
  if (channels === 'sms') return BROADCAST_PER_MINUTE_TEXT_ONLY;
  return BROADCAST_PER_MINUTE;
}
