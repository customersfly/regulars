import { describe, expect, it } from 'vitest';
import { reviewChartState } from './review-chart';
import {
  addDays,
  buildBuckets,
  levelDelta,
  rangeFor,
  windowOpenedOn,
  type DayPoint
} from './series';

const TODAY = '2026-07-29';
const week = rangeFor('7d');
const month = rangeFor('30d');

const state = (
  points: DayPoint[],
  baseline: number | null = null,
  hasReadings = points.length > 0 || baseline !== null,
  range = week
) => reviewChartState({ today: TODAY, range, points, baseline, hasReadings });

describe('states that are not a chart', () => {
  it('says nothing has been counted when there are no readings', () => {
    expect(state([], null, false)).toEqual({ kind: 'no-readings' });
  });

  it('calls a single reading a baseline rather than a trend', () => {
    expect(state([{ day: TODAY, value: 114 }])).toEqual({ kind: 'baseline-only' });
  });

  it('refuses the range when nothing is known at the window’s opening day', () => {
    // Two readings inside the window, nothing before it: `levelDelta` is null here too.
    const twoDaysIn = [
      { day: addDays(TODAY, -1), value: 40 },
      { day: TODAY, value: 42 }
    ];
    expect(state(twoDaysIn, null, true, month)).toEqual({ kind: 'baseline-only' });
    expect(levelDelta(twoDaysIn, TODAY, month, null)).toBeNull();
  });

  it('draws the shorter range that the same restaurant can answer', () => {
    // 7 days opens on a day this restaurant does have a reading for.
    const tracked = Array.from({ length: 10 }, (_, i) => ({
      day: addDays(TODAY, -(9 - i)),
      value: 40 + i
    }));
    expect(state(tracked, null, true, month).kind).toBe('baseline-only');
    expect(state(tracked, null, true, week).kind).toBe('chart');
  });

  it('reports a flat window as no change, not as an empty chart', () => {
    expect(state([{ day: addDays(TODAY, -10), value: 114 }], 114)).toEqual({ kind: 'no-change' });
  });
});

describe('the chart', () => {
  const climbing = [
    { day: windowOpenedOn(TODAY, week), value: 100 },
    { day: addDays(TODAY, -3), value: 104 },
    { day: TODAY, value: 109 }
  ];

  it('starts at zero and ends at the total gained', () => {
    const result = state(climbing);
    if (result.kind !== 'chart') throw new Error(`expected a chart, got ${result.kind}`);
    expect(result.buckets[0].value).toBe(0);
    expect(result.buckets.at(-1)!.value).toBe(9);
  });

  it('never falls below zero, since the opening level is the floor', () => {
    const result = state(climbing);
    if (result.kind !== 'chart') throw new Error('expected a chart');
    expect(result.buckets.every((b) => b.value >= 0)).toBe(true);
  });

  it('peaks at exactly the number the tile’s delta shows', () => {
    // The assertion this module exists for: the chart and the tile's delta share an opening level.
    for (const range of [week, month]) {
      const result = reviewChartState({
        today: TODAY,
        range,
        points: climbing,
        // So the 30-day window has an opening level too.
        baseline: 90,
        hasReadings: true
      });
      if (result.kind !== 'chart') throw new Error('expected a chart');
      const delta = levelDelta(climbing, TODAY, range, 90)!;
      expect(result.buckets.at(-1)!.value).toBe(delta.value);
    }
  });

  it('holds the line across days with no reading, and spans the whole window', () => {
    const result = state([
      { day: windowOpenedOn(TODAY, week), value: 100 },
      { day: addDays(TODAY, -3), value: 105 }
    ]);
    if (result.kind !== 'chart') throw new Error('expected a chart');
    // Seven buckets, not four: the opening level seeds the bucketing.
    expect(result.buckets.map((b) => b.value)).toEqual([0, 0, 0, 5, 5, 5, 5]);
  });

  it('grows from the baseline when the window opened without a reading', () => {
    const result = state([{ day: TODAY, value: 95 }], 87);
    if (result.kind !== 'chart') throw new Error('expected a chart');
    expect(result.buckets.at(-1)!.value).toBe(8);
  });

  it('always spans the whole range, and only draws when the tile has a delta', () => {
    const readings = [
      { day: addDays(TODAY, -40), value: 90 },
      { day: addDays(TODAY, -20), value: 96 },
      { day: TODAY, value: 104 }
    ];
    for (const range of [week, month]) {
      const result = state(readings, null, true, range);
      if (result.kind !== 'chart') throw new Error(`expected a chart for ${range.key}`);
      expect(result.buckets).toHaveLength(buildBuckets(TODAY, range).length);
      expect(result.buckets[0].value).toBe(0);

      const delta = levelDelta(readings, TODAY, range, null);
      expect(delta).not.toBeNull();
      expect(result.buckets.at(-1)!.value).toBe(delta!.value);
    }
  });

  it('shows a decline rather than clamping it away', () => {
    // A deleted review lowers the count.
    const result = state(
      [
        { day: windowOpenedOn(TODAY, week), value: 114 },
        { day: TODAY, value: 112 }
      ],
      null
    );
    if (result.kind !== 'chart') throw new Error('expected a chart');
    expect(result.buckets.at(-1)!.value).toBe(-2);
  });

  it('buckets a 30-day window by day', () => {
    const result = reviewChartState({
      today: TODAY,
      range: month,
      points: climbing,
      baseline: 90,
      hasReadings: true
    });
    if (result.kind !== 'chart') throw new Error('expected a chart');
    expect(result.buckets).toHaveLength(30);
  });
});
