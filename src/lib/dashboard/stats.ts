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
  avgCheckCents: number;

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
