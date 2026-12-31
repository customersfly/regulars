/**
 * How a restaurant's guests use their offer. Shared with the browser; the schema's CHECK
 * `restaurant_redemption_valid` is built from this list, so a change to it needs a migration.
 */
export const REDEMPTION_MODES = ['online', 'in-store', 'both'] as const;

export type Redemption = (typeof REDEMPTION_MODES)[number];

/** The select's labels, written for an operator choosing on the guest's behalf. */
export const REDEMPTION_LABELS: Record<Redemption, string> = {
  online: 'Online only',
  'in-store': 'In the restaurant only',
  both: 'Online or in the restaurant',
};

/** Whether the "Order online" door exists, which needs an ordering site or a phone behind it. */
export function redeemsOnline(mode: Redemption): boolean {
  return mode !== 'in-store';
}

/** Whether the "Redeem in store" door exists. */
export function redeemsInStore(mode: Redemption): boolean {
  return mode !== 'online';
}

/** Whether every offer link has somewhere to send an order. */
export function hasOrderingWay(restaurant: {
  redemption: Redemption;
  orderingUrl: string | null;
  orderingPhone: string | null;
}): boolean {
  return (
    !redeemsOnline(restaurant.redemption) ||
    Boolean(restaurant.orderingUrl || restaurant.orderingPhone)
  );
}

/** The doors an offer is worded for: at most one of `online` and `call`, `inStore` beside either. */
export interface OfferDoors {
  online: boolean;
  call: boolean;
  inStore: boolean;
}

/**
 * The restaurant's doors as a message words them: the mode, narrowed by what it has to order
 * with. A phone and no site is a call; a site, phone or not, is "order online". An online door
 * with nothing behind it yet is still worded as online: the setup gap is the page's to show.
 */
export function offerDoors(restaurant: {
  redemption: Redemption;
  orderingUrl: string | null;
  orderingPhone: string | null;
}): OfferDoors {
  const inStore = redeemsInStore(restaurant.redemption);
  if (!redeemsOnline(restaurant.redemption)) return { online: false, call: false, inStore };
  const call = !restaurant.orderingUrl && Boolean(restaurant.orderingPhone);
  return { online: !call, call, inStore };
}

/** How a restaurant's results name a used gift, in the terms of its doors. */
export interface UseWording {
  /** The rate's name on a tile. */
  rateLabel: string;
  /** Completes "N of M welcome offers ...". */
  counted: string;
  /** Completes "after a guest ...". */
  engagement: string;
}

export const USE_WORDING: Record<Redemption, UseWording> = {
  online: {
    rateLabel: 'Click-through rate',
    counted: 'clicked',
    engagement: 'uses their ordering link',
  },
  'in-store': {
    rateLabel: 'Redemption rate',
    counted: 'redeemed in store',
    engagement: 'redeems their gift in store',
  },
  both: {
    rateLabel: 'Offer use rate',
    counted: 'used online or in store',
    engagement: 'uses their gift, online or in store',
  },
};
