import {
  bucketLast,
  buildBuckets,
  levelAt,
  windowOpenedOn,
  type Bucket,
  type DayPoint,
  type Range
} from './series';

/**
 * What the review chart should draw, or why it should not draw anything.
 *
 * A running total is the one series on this dashboard that can be *unknown*
 * rather than zero, and it has four genuinely different states. Deciding between
 * them is worth keeping out of the template and under test — the off-by-one that
 * once put the chart's peak one review below the badge above it lived here.
 *
 * The copy for each state stays in the component: this decides which case holds,
 * not how to word it.
 */
export type ReviewChartState =
  | {
      /** Reviews gained since the window opened, always starting from zero. */
      kind: 'chart';
      buckets: Bucket[];
    }
  /** No readings at all — nothing has been counted yet. */
  | { kind: 'no-readings' }
  /**
   * Readings exist, but none at or before this window's opening day, so there is
   * no level to measure a gain from. A shorter range may well have one.
   */
  | { kind: 'baseline-only' }
  /** Readings, but no movement across this window. Honest, and not a chart. */
  | { kind: 'no-change' };

/**
 * Net new reviews across the window, bucketed for the chart.
 *
 * Plotted as the gain rather than the total, and the reason is the y-axis. A
 * total climbing 87 → 114 on a zero-based axis is a nearly flat line, with the
 * growth invisible; the way to make it legible is not to truncate the axis under
 * a filled area — that is how a chart flatters itself — but to plot the quantity
 * that genuinely starts at zero.
 *
 * The opening level is the reading from *before* the window, the same one the
 * tile's delta measures against, so the chart's peak and the badge above it are
 * always the same number.
 */
export function reviewChartState(input: {
  today: string;
  range: Range;
  points: readonly DayPoint[];
  baseline: number | null;
  /** Whether any reading exists at all — the summary the page shows. */
  hasReadings: boolean;
}): ReviewChartState {
  const { today, range, points, baseline, hasReadings } = input;
  if (!hasReadings) return { kind: 'no-readings' };

  /**
   * The level the window opened at — the same one the tile's delta measures
   * against, so the chart's peak and the badge above it are the same number.
   *
   * It seeds the bucketing as well as being the base subtracted from it. Seeding
   * with `baseline` instead — the reading from before the *whole* fetched
   * history — silently truncated the left edge: any restaurant whose last
   * reading before this window fell somewhere in between opened on `null`, those
   * buckets were dropped as unknown, and a 30-day chart quietly began on day 12.
   */
  const opening = levelAt(points, windowOpenedOn(today, range), baseline);

  /**
   * Not knowing the opening level is `baseline-only`, not a shorter chart.
   *
   * Falling back to the first reading *inside* the window looked generous and
   * was two lies at once: the chart plotted a gain measured from somewhere other
   * than where its own axis claimed the window started, and it did so in the one
   * case where `levelDelta` returns null — so the card drew a climb while the
   * badge directly above it showed nothing at all. A restaurant two days into
   * tracking got a two-point line under a control reading "30 days".
   *
   * Returning early instead makes the invariant hold: the chart renders exactly
   * when the tile has a delta, always spans the full range, and always peaks at
   * that delta. A shorter range still draws as soon as its own opening is known.
   */
  if (opening === null) return { kind: 'baseline-only' };

  const buckets = buildBuckets(today, range);
  // Every bucket is known now, since `opening` seeds the carry-forward.
  const levels = bucketLast(points, buckets, opening);
  const netNew = levels.map((b) => ({ ...b, value: (b.value as number) - opening }));
  if (netNew.every((b) => b.value === 0)) return { kind: 'no-change' };
  return { kind: 'chart', buckets: netNew };
}
