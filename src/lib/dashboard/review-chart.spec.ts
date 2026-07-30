import { describe, expect, it } from 'vitest';
import { reviewChartState } from './review-chart';
import { addDays, levelDelta, rangeFor, windowOpenedOn, type DayPoint } from './series';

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
    // Preserves the behaviour the page has always had: one reading gives a
    // starting count and nothing to compare it with, so claiming a trend — or
    // showing a zero that reads as "nobody reviewed us" — would be a lie.
    expect(state([{ day: TODAY, value: 114 }])).toEqual({ kind: 'baseline-only' });
  });

  it('reports a flat window as no change, not as an empty chart', () => {
    // A restaurant holding at 114 has reviews; it just gained none this week. A
    // line pinned to zero would read as "we have no reviews".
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
    // The assertion this module exists for. Computed separately, the chart used
    // the first bucket *inside* the window as its opening level and the tile used
    // the day before it, so the chart peaked one review below its own badge.
    for (const range of [week, month]) {
      const result = reviewChartState({
        today: TODAY,
        range,
        points: climbing,
        // A baseline, so the 30-day window has an opening level too and both
        // sides are defined for the comparison.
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
    // Seven buckets, not four: the opening level seeds the bucketing, so the days
    // before the first in-window reading sit flat at zero instead of being
    // dropped as unknown and truncating the chart's left edge.
    expect(result.buckets.map((b) => b.value)).toEqual([0, 0, 0, 5, 5, 5, 5]);
  });

  it('grows from the baseline when the window opened without a reading', () => {
    const result = state([{ day: TODAY, value: 95 }], 87);
    if (result.kind !== 'chart') throw new Error('expected a chart');
    expect(result.buckets.at(-1)!.value).toBe(8);
  });

  it('opens at its first reading when nothing precedes the window', () => {
    // No baseline and no earlier reading, so the first known bucket is the only
    // honest floor. The gain is measured from there rather than from a zero we
    // cannot justify.
    const result = state([
      { day: addDays(TODAY, -4), value: 40 },
      { day: TODAY, value: 46 }
    ]);
    if (result.kind !== 'chart') throw new Error('expected a chart');
    expect(result.buckets[0].value).toBe(0);
    expect(result.buckets.at(-1)!.value).toBe(6);
  });

  it('shows a decline rather than clamping it away', () => {
    // A deleted review lowers the count. The chart is worth trusting only if it
    // reports that too.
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
