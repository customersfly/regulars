import { LEAD_NOTIFY_EMAIL } from '$app/env/private';

/**
 * Who inside CustomersFly hears about platform events: `LEAD_NOTIFY_EMAIL`,
 * comma-separated. Empty is a valid, silent configuration.
 */
export function platformNotifyRecipients(): string[] {
  return (LEAD_NOTIFY_EMAIL ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
}
