export const SITE_URL = 'https://customersfly.com';
export const SITE_NAME = 'CustomersFly';
export const TAGLINE = 'Turning first-time guests into repeat customers';

/**
 * The address the public site prints and the contact form falls back to: a
 * real mailbox a person reads, unlike EMAIL_FROM, which is send-only.
 */
export const CONTACT_EMAIL = 'will@customersfly.com';

/** The longest contact-form message: the action's limit and the page's countdown. */
export const CONTACT_MESSAGE_MAX = 4000;

// Shown in email footers (CAN-SPAM requires a physical address). Matches the
// address on the Twilio toll-free verification, deliberately.
export const COMPANY_ADDRESS = 'CustomersFly, 38 Poplar Street, Belmont, MA 02478';

/** What a signup with no partner or referral is called wherever sources are listed. */
export const DIRECT_SOURCE = 'Table card / direct';

/**
 * Recipients one broadcast reaches per minute, the drain's batch size. Here
 * rather than in `broadcast-drain.ts` because the composer quotes it and cannot
 * import the database. One per channel mix: a recipient on both channels takes
 * two provider calls. The arithmetic is at the drain's `limit` in broadcast-drain.ts.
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
