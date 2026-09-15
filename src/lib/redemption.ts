/**
 * How a restaurant's guests use their offer. Framework-free: a component cannot
 * import the schema. The CHECK `restaurant_redemption_valid` is the same list;
 * keep the two in step.
 */

export const REDEMPTION_MODES = ['online', 'in-store', 'both'] as const;

export type Redemption = (typeof REDEMPTION_MODES)[number];

/** Whether the "Order online" door exists, so the link needs an ordering site. */
export function redeemsOnline(mode: Redemption): boolean {
  return mode !== 'in-store';
}

/** Whether the "Redeem in store" door exists, so the link opens the hosted page. */
export function redeemsInStore(mode: Redemption): boolean {
  return mode !== 'online';
}

/** The select's labels, written for an admin choosing on the guest's behalf. */
export const REDEMPTION_LABELS: Record<Redemption, string> = {
  online: 'Online only',
  'in-store': 'In the restaurant only',
  both: 'Online or in the restaurant'
};

/**
 * The numerator of a restaurant's engagement rate, in the terms of its doors. A
 * restaurant switched between modes keeps the stamps from its old door, so a
 * rate over `used` on a counter restaurant would count old clicks as redemptions.
 */
export function usedFor(
  mode: Redemption,
  counts: { clicked: number; redeemed: number; used: number }
): number {
  if (mode === 'both') return counts.used;
  return mode === 'in-store' ? counts.redeemed : counts.clicked;
}

/** A form value as a mode, or null for anything that is not one. */
export function parseRedemption(value: string | null | undefined): Redemption | null {
  return (REDEMPTION_MODES as readonly string[]).includes(value ?? '')
    ? (value as Redemption)
    : null;
}
