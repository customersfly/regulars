import { env } from '$env/dynamic/private';

/**
 * Who inside CustomersFly hears about platform events — demo leads and a
 * scheduled job that has stopped running.
 *
 * `LEAD_NOTIFY_EMAIL` is comma-separated, and `sendEmail` takes the whole list
 * in one call rather than one send per address. The name is narrower than the
 * job now that job-health alerts share it; it stays because renaming it means
 * a Cloudflare secret change synchronized with a deploy, for no behaviour.
 *
 * Empty is a valid, silent configuration: a deployment with nobody to notify
 * sends nothing rather than failing.
 */
export function platformNotifyRecipients(): string[] {
  return (env.LEAD_NOTIFY_EMAIL ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
}
