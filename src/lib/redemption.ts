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
 * online door, or one with the ordering site or the phone behind it. Every form
 * that could leave a restaurant without one refuses to, and the writes re-check
 * it as they land (`#lib/server/ordering-way`).
 */
export function hasOrderingWay(rest: OrderingWays): boolean {
  return !redeemsOnline(rest.redemption) || Boolean(rest.orderingUrl || rest.orderingPhone);
}

/** The doors an offer is worded for: at most one of `online` and `call`, and `inStore` beside either. */
export interface OfferDoors {
  online: boolean;
  call: boolean;
  inStore: boolean;
}

/**
 * The restaurant's doors as a message's words see them: the mode, narrowed by
 * what it has to order with. A phone with no site is a call, since the link
 * opens the page where the call door stands alone; with a site it is "order
 * online", phone or not. A restaurant with an online door and nothing behind
 * it yet (a setup gap) is worded as online: the 404 or the bare page is the
 * gap's to show, not the message's to explain. A gift's own link is not
 * consulted, so a phone-only restaurant's gift with one is still worded as a call.
 */
export function offerDoors(rest: OrderingWays): OfferDoors {
  const inStore = redeemsInStore(rest.redemption);
  if (!redeemsOnline(rest.redemption)) return { online: false, call: false, inStore };
  const call = !rest.orderingUrl && Boolean(rest.orderingPhone);
  return { online: !call, call, inStore };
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
