import {
  bucketLast,
  buildBuckets,
  levelAt,
  windowOpenedOn,
  type Bucket,
  type DayPoint,
  type Range
} from './series';

/** What the review chart should draw, or why it should not draw anything. The copy stays in the component. */
export type ReviewChartState =
  | {
      /** Reviews gained since the window opened, always starting from zero. */
      kind: 'chart';
      buckets: Bucket[];
    }
  /** No readings at all. */
  | { kind: 'no-readings' }
  /** Readings exist, but none at or before this window's opening day. A shorter range may have one. */
  | { kind: 'baseline-only' }
  /** Readings, but no movement across this window. */
  | { kind: 'no-change' };

/**
 * Net new reviews across the window, bucketed for the chart. Plotted as the gain
 * rather than the total, so the y-axis starts at zero without being truncated.
 * The opening level is the same one the tile's delta measures against, so the
 * chart's peak and the badge above it are always the same number.
 */
export function reviewChartState(input: {
  today: string;
  range: Range;
  points: readonly DayPoint[];
  baseline: number | null;
  hasReadings: boolean;
}): ReviewChartState {
  const { today, range, points, baseline, hasReadings } = input;
  if (!hasReadings) return { kind: 'no-readings' };

  // Seeds the bucketing as well as being subtracted from it. Seeding with
  // `baseline` (the reading before the whole fetched history) truncated the
  // left edge of the chart.
  const opening = levelAt(points, windowOpenedOn(today, range), baseline);

  // Not a shorter chart: the chart renders exactly when the tile has a delta,
  // so falling back to the first reading inside the window would draw a climb
  // under a badge showing nothing.
  if (opening === null) return { kind: 'baseline-only' };

  const buckets = buildBuckets(today, range);
  const levels = bucketLast(points, buckets, opening);
  const netNew = levels.map((b) => ({ ...b, value: (b.value as number) - opening }));
  if (netNew.every((b) => b.value === 0)) return { kind: 'no-change' };
  return { kind: 'chart', buckets: netNew };
}
