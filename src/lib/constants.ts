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
 */
export const BROADCAST_PER_MINUTE = 100;
