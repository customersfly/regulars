export const SITE_URL = 'https://customersfly.com';
export const SITE_NAME = 'CustomersFly';
export const TAGLINE = 'Turning first-time guests into repeat customers';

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
 * Three numbers now, one per channel mix, because the pace *is* the batch
 * size: a texting recipient costs more subrequests, so a texting run drains
 * fewer per tick, and a status line quoting the email-only figure at an
 * email-and-text run would promise half the real wait. The subrequest
 * arithmetic that fixes each value is on `BATCH` in broadcast-drain.ts.
 */
export const BROADCAST_PER_MINUTE = 100;
export const BROADCAST_PER_MINUTE_BOTH = 45;
export const BROADCAST_PER_MINUTE_TEXT_ONLY = 70;

/** The per-minute figure for a given `campaign.channels` value. */
export function broadcastPerMinute(channels: string): number {
  if (channels === 'both') return BROADCAST_PER_MINUTE_BOTH;
  if (channels === 'sms') return BROADCAST_PER_MINUTE_TEXT_ONLY;
  return BROADCAST_PER_MINUTE;
}
