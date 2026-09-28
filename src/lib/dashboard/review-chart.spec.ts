import { describe, expect, it } from 'vitest';
import { reviewChartState } from './review-chart';
import {
  addDays,
  buildBuckets,
  rangeFor,
  windowOpenedOn,
  type DayPoint,
  type Range
} from './series';

const TODAY = '2026-07-29';
const week = rangeFor('7d');
const month = rangeFor('30d');

const state = (
  points: DayPoint[],
  { baseline = null, range = week }: { baseline?: number | null; range?: Range } = {}
) =>
  reviewChartState({
    today: TODAY,
    range,
    points,
    baseline,
    hasReadings: points.length > 0 || baseline !== null
  });

/** The chart's values, or the state's kind when it is not a chart. */
const gained = (result: ReturnType<typeof reviewChartState>) =>
  result.kind === 'chart' ? result.buckets.map((b) => b.value) : result.kind;

describe('reviewChartState', () => {
  it('names why it draws nothing: no readings, none at the window’s opening, or no movement', () => {
    const twoDaysIn = [
      { day: addDays(TODAY, -1), value: 40 },
      { day: TODAY, value: 42 }
    ];
    expect([
      state([]),
      // A single reading is a baseline, not a trend.
      state([{ day: TODAY, value: 114 }]),
      // Two readings inside the window, nothing before it.
      state(twoDaysIn, { range: month }),
      // A flat window is no change, not an empty chart.
      state([{ day: addDays(TODAY, -10), value: 114 }], { baseline: 114 })
    ]).toEqual([
      { kind: 'no-readings' },
      { kind: 'baseline-only' },
      { kind: 'baseline-only' },
      { kind: 'no-change' }
    ]);
  });

  it('draws the shorter range that the same restaurant can answer', () => {
    // 7 days opens on a day this restaurant does have a reading for; 30 does not.
    const tracked = Array.from({ length: 10 }, (_, i) => ({
      day: addDays(TODAY, -(9 - i)),
      value: 40 + i
    }));
    expect(state(tracked, { range: month }).kind).toBe('baseline-only');
    expect(state(tracked, { range: week }).kind).toBe('chart');
  });

  it('spans the whole window from zero, holding the line across days with no reading', () => {
    // Seven buckets, not four: the opening level seeds the bucketing.
    const points = [
      { day: windowOpenedOn(TODAY, week), value: 100 },
      { day: addDays(TODAY, -3), value: 105 }
    ];
    expect(gained(state(points))).toEqual([0, 0, 0, 5, 5, 5, 5]);
  });

  it('measures the gain from the reading before the window opened, else from the baseline', () => {
    const climbing = [
      { day: windowOpenedOn(TODAY, week), value: 100 },
      { day: addDays(TODAY, -3), value: 104 },
      { day: TODAY, value: 109 }
    ];
    const older = [
      { day: addDays(TODAY, -40), value: 90 },
      { day: addDays(TODAY, -20), value: 96 },
      { day: TODAY, value: 104 }
    ];
    const rows: [points: DayPoint[], baseline: number | null, range: Range, total: number][] = [
      // 7 days opens on the 100 reading; 30 days opens before any, on the baseline of 90.
      [climbing, 90, week, 9],
      [climbing, 90, month, 19],
      // A window that opened without a reading grows from the baseline.
      [[{ day: TODAY, value: 95 }], 87, week, 8],
      // The reading before the window, however far back, is the opening level.
      [older, null, week, 8],
      [older, null, month, 14]
    ];
    for (const [points, baseline, range, total] of rows) {
      const values = gained(state(points, { baseline, range }));
      expect(values).toHaveLength(buildBuckets(TODAY, range).length);
      expect([values[0], (values as number[]).at(-1)]).toEqual([0, total]);
    }
  });

  it('shows a decline rather than clamping it away', () => {
    // A deleted review lowers the count.
    const falling = [
      { day: windowOpenedOn(TODAY, week), value: 114 },
      { day: TODAY, value: 112 }
    ];
    expect(gained(state(falling)).at(-1)).toBe(-2);
  });
});
