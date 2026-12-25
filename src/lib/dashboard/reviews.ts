import {
  addDays,
  bucketLast,
  buildBuckets,
  levelAt,
  type Bucket,
  type DayPoint,
  type Range,
} from './series.js';

/** What the review chart draws, or why it draws nothing. The words are the component's. */
export type ReviewChart =
  | { kind: 'chart'; buckets: Bucket[] }
  /** No reading at all. */
  | { kind: 'no-readings' }
  /** Readings, but none from before this range opened: a shorter range may have one. */
  | { kind: 'no-baseline' }
  | { kind: 'no-change' };

/**
 * Net new Google reviews across the range: each bucket's level less the level the day before
 * the range opened, so the axis starts at zero. A day without a reading carries the level
 * before it. Without an opening level nothing is charted: measured from the first reading
 * inside the range, the climb would start somewhere other than where the axis says.
 */
export function reviewChart(input: {
  today: string;
  range: Range;
  points: readonly DayPoint[];
  baseline: number | null;
  hasReadings: boolean;
}): ReviewChart {
  const { today, range, points, baseline } = input;
  if (!input.hasReadings) return { kind: 'no-readings' };
  const opening = levelAt(points, addDays(today, -range.days), baseline);
  if (opening === null) return { kind: 'no-baseline' };
  const buckets = bucketLast(points, buildBuckets(today, range), opening).map((b) => ({
    ...b,
    value: (b.value ?? opening) - opening,
  }));
  return buckets.every((b) => b.value === 0) ? { kind: 'no-change' } : { kind: 'chart', buckets };
}
