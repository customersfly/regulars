import type { DayPoint } from './series';
import type { Redemption } from '#lib/redemption.js';

/**
 * What the results dashboard is drawn from. Declared here, not in
 * `#lib/server`, because the components cannot import from there.
 */

/** The daily series behind the charts and the period deltas. */
export interface DashboardHistory {
  signups: DayPoint[];
  /** First clicks on tracked ordering links, by the day the click landed. */
  clicks: DayPoint[];
  /** In-store redemptions by day. Always present, empty for an online-only restaurant. */
  redemptions: DayPoint[];
  /** Google review totals as of each day one was read. A level, not a flow. */
  reviews: DayPoint[];
  /** The last reading before the window, so a chart can open at the right level. */
  reviewBaseline: number | null;
}

/** Where a restaurant's Google reviews stand, when we have readings at all. */
export interface ReviewSummary {
  /** The first reading we ever took. */
  start: number;
  current: number;
  /** Star average, when Google reported one. */
  rating: number | null;
  /** When we started counting. No reading count here: `reviewChartState` decides that per window. */
  since: string;
  /** Figures are as of this reading, not live. */
  updatedAt: string;
}

export interface DashboardStats {
  /** Today in the restaurant's timezone, `'YYYY-MM-DD'`, so bucket boundaries are its days, not the viewer's. */
  today: string;
  /** The restaurant's IANA zone, for the labels built from an instant ("as of"). */
  timezone: string;

  /** Decides which tiles are drawn. Carried, not inferred from counts: a counter restaurant with no redemptions yet still wants the tile at zero. */
  redemption: Redemption;

  /** Lifetime totals, which is what the tiles report. */
  signups: number;
  /** Welcome offers sent — the rate denominators, ≈ signups. */
  issued: number;
  /** Offers whose tracked ordering link was clicked at least once; a call counts. */
  clicked: number;
  /** Of those, offers whose guest tapped Call to order. */
  called: number;
  /** Offers the guest redeemed in store, in front of staff. */
  redeemed: number;
  /**
   * Offers used through the doors the restaurant has, each counted once: the
   * clicks for online, the redemptions in store, either for both (`use-rule`).
   */
  used: number;
  /** `used / issued`, worded by `USE_WORDING`. Null rather than 0/0 when nothing has been issued. */
  rate: number | null;

  reviews: ReviewSummary | null;
  /** Only refines the empty-state wording; `reviews` decides whether there is a chart. */
  hasPlaceId: boolean;

  history: DashboardHistory;

  /** Signups per source (tables first, then each partner code) by local day. Empty unless the restaurant has a partner. */
  sources: SourceStats[];
}

/**
 * One source of signups: the restaurant's own tables (`id` null), guests' own
 * referral links (`id` 'referrals', a sentinel no partner id can equal), or a partner code.
 */
export interface SourceStats {
  id: string | null;
  name: string;
  /** A retired partner still credited with signups inside the window. */
  retired: boolean;
  /** Guests who joined through this source, by local signup day. */
  signups: DayPoint[];
  /** Of those, by the same signup day, the guests who have used their welcome offer. */
  used: DayPoint[];
}
