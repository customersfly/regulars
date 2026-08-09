import type { DayPoint } from './series';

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
  redemptions: DayPoint[];
  /** Recorded checks plus unrecorded redemptions at the average check, in cents. */
  estimatedCents: DayPoint[];
  /** The measured half of the above, in cents. */
  recordedCents: DayPoint[];
  /** Google review totals as of each day one was read. A level, not a flow. */
  reviews: DayPoint[];
  /** The last reading before the window, so a chart can open at the right level. */
  reviewBaseline: number | null;
}

/**
 * Where the average check behind the revenue estimate came from.
 *
 * Declared here with the rest of the contract rather than beside the query that
 * derives it, because the components read it and they cannot import from
 * `$lib/server`.
 */
export type AvgCheckSource =
  /** `restaurant.avg_check_cents`, set by an admin. Always wins when present. */
  | 'configured'
  /** Derived from this restaurant's own recorded checks, because none was set. */
  | 'recorded'
  /** None set and too few checks to derive one — nothing is estimated. */
  | 'none';

/** What an unrecorded redemption is valued at, and how much to trust it. */
export interface AvgCheck {
  /** Zero only when `source` is `'none'`, which is the one case nothing is estimated. */
  cents: number;
  source: AvgCheckSource;
  /**
   * Recorded checks on file, so the page can say how thin a derived figure is.
   * Meaningful for `'recorded'` and `'none'`; always 0 for `'configured'`,
   * where the number is the admin's and the sample was never counted.
   */
  sampleSize: number;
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

  /** Lifetime totals, which is what the four tiles report. */
  signups: number;
  signupsThisWeek: number;
  /** The redemption-rate denominator; expired-but-unredeemed offers stay in it. */
  issued: number;
  redeemed: number;
  /** Null rather than 0/0 — a restaurant that has issued nothing has no rate. */
  redemptionRate: number | null;
  recordedCents: number;
  estimatedCents: number;
  /**
   * What the unrecorded redemptions in `estimatedCents` were valued at, and
   * where that number came from.
   *
   * Anything quoting the average to the owner must quote *this* rather than
   * `restaurant.avg_check_cents`: for a restaurant with no configured average
   * they are different numbers, and only one of them is the one the figure
   * above was actually built from.
   */
  avgCheck: AvgCheck;

  reviews: ReviewSummary | null;
  /**
   * Whether a Google listing is connected at all. Only refines the empty-state
   * wording: whether the review card has anything to draw is decided by
   * `reviews`, so the demo restaurant — which has no place ID — still gets a
   * chart from its own figures.
   */
  hasPlaceId: boolean;

  history: DashboardHistory;
}
