import {
  addDays,
  bucketLast,
  buildBuckets,
  HISTORY_DAYS,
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
  /** A single reading: a baseline, not a trend. */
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
  const opening = levelAt(
    points,
    windowOpenedOn(today, range),
    addDays(today, -HISTORY_DAYS),
    baseline
  );

  const buckets = buildBuckets(today, range);
  const known = bucketLast(points, buckets, opening).filter((b) => b.value !== null);
  if (known.length < 2) return { kind: 'baseline-only' };

  // `?? known[0]` covers the restaurant whose first reading ever is inside this
  // window: there is no earlier level to grow from, so the first bucket is it.
  const base = opening ?? (known[0].value as number);
  const netNew = known.map((b) => ({ ...b, value: (b.value as number) - base }));
  if (netNew.every((b) => b.value === 0)) return { kind: 'no-change' };
  return { kind: 'chart', buckets: netNew };
}
