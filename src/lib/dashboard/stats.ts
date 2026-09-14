import type { DayPoint } from './series';
import type { Redemption } from '$lib/redemption';

/**
 * What the results dashboard is drawn from.
 *
 * Deliberately declared here rather than in `$lib/server/dashboard-history.ts`,
 * even though that is what fills most of it: this shape is the contract between
 * the loads and the components, and the components cannot import from
 * `$lib/server`. So the server module depends on this one and not the reverse.
 *
 * Both dashboards produce it — the owner's from its restaurant's rows, the
 * public demo's from the demo restaurant plus its baseline constants — which is
 * what lets them render the identical components.
 */

/** The daily series behind the charts and the period deltas. */
export interface DashboardHistory {
  signups: DayPoint[];
  /** First clicks on tracked ordering links, by the day the click landed. */
  clicks: DayPoint[];
  /**
   * In-store redemptions, by the day the guest tapped "Redeem in store".
   * Always present, empty for an online-only restaurant, so the contract has
   * one shape; `redemption` decides whether anything is drawn from it.
   */
  redemptions: DayPoint[];
  /** Google review totals as of each day one was read. A level, not a flow. */
  reviews: DayPoint[];
  /** The last reading before the window, so a chart can open at the right level. */
  reviewBaseline: number | null;
}

/** Where a restaurant's Google reviews stand, when we have readings at all. */
export interface ReviewSummary {
  /** The first reading we ever took — the restaurant's baseline. */
  start: number;
  current: number;
  /** Star average, when Google reported one. */
  rating: number | null;
  /**
   * When we started counting.
   *
   * There is deliberately no reading *count* here. "One reading is a baseline,
   * not a trend" is a question about the selected window rather than about all
   * of history — a restaurant with a year of readings still has nothing to draw
   * for a 7-day window that contains one — so `reviewChartState` answers it from
   * the bucketed series instead.
   */
  since: string;
  /** Figures are as of this reading, not live. */
  updatedAt: string;
}

export interface DashboardStats {
  /**
   * Today in the restaurant's timezone, `'YYYY-MM-DD'`. Decided on the server so
   * every bucket boundary is the restaurant's day and not the viewer's — an owner
   * in Denver checking a New York restaurant sees New York's days.
   */
  today: string;
  /**
   * The restaurant's IANA zone. Carried so the few labels built from an *instant*
   * rather than a calendar day — "as of", "counting since" — can be rendered in
   * it too, instead of drifting to whichever zone the reader is in.
   */
  timezone: string;

  /**
   * How this restaurant's guests use their offer, which decides which tiles
   * the page draws: the click tile and chart for a restaurant with an online
   * door, the redemption tile and chart for one with an in-store door, both
   * for `both`. Carried rather than inferred from the counts, because a
   * counter restaurant with no redemptions yet still wants the redemption
   * tile at zero, not a click tile that can never move.
   */
  redemption: Redemption;

  /** Lifetime totals, which is what the tiles report. */
  signups: number;
  signupsThisWeek: number;
  /** Welcome offers sent — the rate denominators, ≈ signups. */
  issued: number;
  /** Offers whose tracked ordering link was clicked at least once. */
  clicked: number;
  /** Offers the guest redeemed in store, in front of staff. */
  redeemed: number;
  /**
   * Offers used either way — clicked or redeemed, each offer counted once
   * however many of the two it did. The numerator of `useRate`.
   */
  used: number;
  /** Null rather than 0/0 — a restaurant that has issued nothing has no rate. */
  clickRate: number | null;
  /** `used / issued`, the rate a restaurant with an in-store door reads. */
  useRate: number | null;

  reviews: ReviewSummary | null;
  /**
   * Whether a Google listing is connected at all. Only refines the empty-state
   * wording: whether the review card has anything to draw is decided by
   * `reviews`, so the demo restaurant — which has no place ID — still gets a
   * chart from its own figures.
   */
  hasPlaceId: boolean;

  history: DashboardHistory;

  /**
   * Signups per source — the restaurant's own tables and each partner code —
   * by local signup day over the history window (decisions.md §53).
   *
   * Empty unless the restaurant has a partner; otherwise the direct row first.
   * Daily series rather than totals so the range control scopes this table the
   * way it scopes everything else under the tiles, with no query.
   */
  sources: SourceStats[];
}

/** One source of signups: the restaurant's own tables (`id` null) or a partner code. */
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
