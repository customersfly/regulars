/**
 * How a restaurant's guests use their offer. Framework-free: a component cannot
 * import the schema. The CHECK `restaurant_redemption_valid` is the same list;
 * keep the two in step.
 */

export const REDEMPTION_MODES = ['online', 'in-store', 'both'] as const;

export type Redemption = (typeof REDEMPTION_MODES)[number];

/** Whether the "Order online" door exists, so the link needs an ordering site or a phone. */
export function redeemsOnline(mode: Redemption): boolean {
  return mode !== 'in-store';
}

/** Whether the "Redeem in store" door exists, so the link opens the hosted page. */
export function redeemsInStore(mode: Redemption): boolean {
  return mode !== 'online';
}

/** What a restaurant has to take an order with, beside its mode. */
export interface OrderingWays {
  redemption: Redemption;
  orderingUrl: string | null;
  orderingPhone: string | null;
}

/**
 * Whether every offer link has somewhere to send an order: a mode without an
 * online door, or one with the ordering site or the phone behind it. The three
 * forms that could leave a restaurant without one refuse to.
 */
export function hasOrderingWay(rest: OrderingWays): boolean {
  return !redeemsOnline(rest.redemption) || Boolean(rest.orderingUrl || rest.orderingPhone);
}

/**
 * The doors a restaurant's links open: the mode, narrowed by what it has to
 * order with. A gift's own link can still open an online door this calls shut;
 * the words a message chooses go by the restaurant's.
 */
export interface Doors {
  online: boolean;
  call: boolean;
  store: boolean;
}

export function doorsOf(rest: OrderingWays): Doors {
  const online = redeemsOnline(rest.redemption);
  return {
    online: online && Boolean(rest.orderingUrl),
    call: online && Boolean(rest.orderingPhone),
    store: redeemsInStore(rest.redemption)
  };
}

/** The select's labels, written for an admin choosing on the guest's behalf. */
export const REDEMPTION_LABELS: Record<Redemption, string> = {
  online: 'Online only',
  'in-store': 'In the restaurant only',
  both: 'Online or in the restaurant'
};

/**
 * How a restaurant's results name a used gift, in the terms of its doors. What
 * counts as used is the same rule in SQL (`#lib/server/use-rule`): a click for
 * online, a redemption in store, either for both. A restaurant switched between
 * modes keeps the stamps from its old door, so a counter restaurant's old
 * clicks are not uses.
 */
export interface UseWording {
  /** The rate's name on a tile. */
  rateLabel: string;
  /** What the counted offers had done, completing "N of M welcome offers …". */
  counted: string;
  /** What the guest does, completing "after a guest …". */
  engagement: string;
}

export const USE_WORDING: Record<Redemption, UseWording> = {
  online: {
    rateLabel: 'Click-through rate',
    counted: 'clicked',
    engagement: 'uses their ordering link'
  },
  'in-store': {
    rateLabel: 'Redemption rate',
    counted: 'redeemed in store',
    engagement: 'redeems their gift in store'
  },
  both: {
    rateLabel: 'Offer use rate',
    counted: 'used online or in store',
    engagement: 'uses their gift, online or in store'
  }
};

/** A form value as a mode, or null for anything that is not one. */
export function parseRedemption(value: string | null | undefined): Redemption | null {
  return (REDEMPTION_MODES as readonly string[]).includes(value ?? '')
    ? (value as Redemption)
    : null;
}

/**
 * The column's string as a mode. An unknown value reads as online: the strict
 * case, whose one door needs an ordering site. The one fallback in the app.
 */
export function modeOf(value: string | null | undefined): Redemption {
  return parseRedemption(value) ?? 'online';
}
