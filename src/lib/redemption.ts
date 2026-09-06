/**
 * How a restaurant's guests use their offer, shared and framework-free like
 * `sms.ts` and `wall-clock.ts`: the admin form's select, the setup-gap rule,
 * the offer page's doors and the dashboard's choice of tiles all read the same
 * three values, and a component cannot import the schema that stores them.
 *
 * - `online`: the tracked link 302s straight to the ordering site, as it
 *   always has. No hosted page, nothing for staff to do.
 * - `in-store`: the link opens the hosted offer page with "Redeem in store"
 *   as its only door. The ordering site is not required.
 * - `both`: the page with both doors.
 *
 * The database CHECK `restaurant_redemption_valid` is the same list; keep the
 * two in step.
 */

export const REDEMPTION_MODES = ['online', 'in-store', 'both'] as const;

export type Redemption = (typeof REDEMPTION_MODES)[number];

/** Whether the "Order online" door exists — the link needs an ordering site. */
export function redeemsOnline(mode: Redemption): boolean {
  return mode !== 'in-store';
}

/** Whether the "Redeem in store" door exists — the link opens the hosted page. */
export function redeemsInStore(mode: Redemption): boolean {
  return mode !== 'online';
}

/** The select's labels, written for an admin choosing on the guest's behalf. */
export const REDEMPTION_LABELS: Record<Redemption, string> = {
  online: 'Online only',
  'in-store': 'In the restaurant only',
  both: 'Online or in the restaurant'
};

/** A form value as a mode, or null for anything that is not one. */
export function parseRedemption(value: string | null | undefined): Redemption | null {
  return (REDEMPTION_MODES as readonly string[]).includes(value ?? '')
    ? (value as Redemption)
    : null;
}
