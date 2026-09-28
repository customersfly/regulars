import { describe, expect, it } from 'vitest';
import {
  addDays,
  bucketLast,
  bucketSum,
  buildBuckets,
  dayFormat,
  flowDelta,
  levelAt,
  niceTop,
  rangeFor,
  tickKeys,
  weekStart,
  windowOpenedOn
} from './series';

// A Wednesday, so week boundaries are visible rather than coincidental.
const TODAY = '2026-07-29';

const week = rangeFor('7d');
const month = rangeFor('30d');
const quarter = rangeFor('90d');

describe('series', () => {
  it('adds days across month ends, leap days and daylight-saving changes', () => {
    const rows: [day: string, n: number, result: string][] = [
      ['2026-07-31', 1, '2026-08-01'],
      ['2026-08-01', -1, '2026-07-31'],
      ['2028-02-28', 1, '2028-02-29'],
      ['2028-03-01', -1, '2028-02-29'],
      // Spring forward has only 23 local hours, fall back 25.
      ['2026-03-08', 1, '2026-03-09'],
      ['2026-11-01', 1, '2026-11-02']
    ];
    expect(rows.map(([day, n]) => addDays(day, n))).toEqual(rows.map((row) => row[2]));
  });

  it('snaps a day to its Monday, matching Postgres date_trunc(week)', () => {
    // Sunday 2026-08-02 belongs to the week that started six days earlier.
    expect(['2026-07-29', '2026-08-02', '2026-07-27'].map(weekStart)).toEqual([
      '2026-07-27',
      '2026-07-27',
      '2026-07-27'
    ]);
  });

  it('gives a daily range one bucket per day, ending today', () => {
    const buckets = buildBuckets(TODAY, week);
    expect(buckets.map((b) => b.start)).toEqual(
      Array.from({ length: 7 }, (_, i) => addDays('2026-07-23', i))
    );
    expect(buckets.every((b) => b.start === b.end)).toBe(true);
  });

  it('snaps a weekly range to Mondays and ends with the week in progress', () => {
    const buckets = buildBuckets(TODAY, quarter);
    expect(buckets.every((b) => weekStart(b.start) === b.start)).toBe(true);
    expect(buckets.every((b) => addDays(b.start, 6) === b.end)).toBe(true);
    // 90 days back is 2026-05-01, whose Monday is 2026-04-27: past the window, so no partial week.
    expect(buckets[0].start).toBe('2026-04-27');
    expect(buckets.at(-1)!.start).toBe('2026-07-27');
    expect(buckets).toHaveLength(14);
  });

  it('sums a flow per bucket, an absent day a zero and days outside the window ignored', () => {
    const points = [
      { day: '2026-01-01', value: 999 },
      { day: '2026-07-27', value: 10 },
      { day: '2026-07-28', value: 5 },
      { day: TODAY, value: 1 }
    ];
    expect(bucketSum(points, buildBuckets(TODAY, week)).map((b) => b.value)).toEqual([
      0, 0, 0, 0, 10, 5, 1
    ]);
    expect(bucketSum(points, buildBuckets(TODAY, quarter)).at(-1)!.value).toBe(16);
    expect(bucketSum([], buildBuckets(TODAY, month)).every((b) => b.value === 0)).toBe(true);
  });

  it('carries a level forward, downwards too, and is null before the first reading, never zero', () => {
    const buckets = buildBuckets(TODAY, week);
    const values = (points: { day: string; value: number }[], baseline?: number) =>
      bucketLast(points, buckets, baseline).map((b) => b.value);

    // Carried across days with none; a deleted review really does lower the count.
    expect(
      values([
        { day: '2026-07-23', value: 100 },
        { day: '2026-07-26', value: 103 },
        { day: '2026-07-28', value: 102 }
      ])
    ).toEqual([100, 100, 100, 103, 103, 102, 102]);
    // The last reading of a day wins, and nothing is invented before the first.
    expect(
      values([
        { day: TODAY, value: 110 },
        { day: TODAY, value: 114 }
      ])
    ).toEqual([null, null, null, null, null, null, 114]);
    // A baseline from before the window opens it.
    expect(values([], 87)).toEqual([87, 87, 87, 87, 87, 87, 87]);
  });

  it('compares a flow with the same-length window immediately before it', () => {
    const previous = { day: '2026-07-20', value: 100 };
    const rows: [points: { day: string; value: number }[], value: number, ratio: number | null][] =
      [
        // Rising, and a decline reported as a negative ratio rather than hidden.
        [[previous, { day: '2026-07-25', value: 90 }, { day: TODAY, value: 60 }], 150, 0.5],
        [[previous, { day: TODAY, value: 40 }], 40, -0.6],
        // No ratio against an empty previous window.
        [[{ day: TODAY, value: 5 }], 5, null],
        // The window before last never leaks into the comparison.
        [[{ day: addDays(TODAY, -20), value: 500 }], 0, null]
      ];
    const deltas = rows.map(([points]) => flowDelta(points, TODAY, week));
    expect(deltas.map((d) => d.value)).toEqual(rows.map((row) => row[1]));
    expect(deltas.map((d) => (d.ratio === null ? null : Number(d.ratio.toFixed(6))))).toEqual(
      rows.map((row) => row[2])
    );
  });

  it('labels a bucket in UTC, a weekly one by the week it opens', () => {
    // A viewer west of Greenwich sees the same day.
    expect(dayFormat('day').tick(TODAY)).toBe('Jul 29');
    expect(dayFormat('day').full(TODAY)).toBe('Wed, Jul 29');
    expect(dayFormat('week').full(buildBuckets(TODAY, quarter).at(-1)!.start)).toBe(
      'Week of Jul 27'
    );
  });

  it('reads a level at a day from the latest reading at or before it, else the baseline', () => {
    const points = [
      { day: '2026-07-20', value: 100 },
      { day: '2026-07-26', value: 103 }
    ];
    const rows: [
      points: typeof points,
      day: string,
      baseline: number | undefined,
      level: number | null
    ][] = [
      [points, '2026-07-26', undefined, 103],
      [points, '2026-07-25', undefined, 100],
      [points, '2026-07-10', 87, 87],
      [points, '2026-07-10', undefined, null],
      // However old the reading, the walk reaches it.
      [[{ day: '2026-01-02', value: 12 }], TODAY, undefined, 12],
      // An empty series ends the walk at once instead of walking the calendar.
      [[], TODAY, 5, 5],
      [[], TODAY, undefined, null]
    ];
    expect(rows.map(([p, day, baseline]) => levelAt(p, day, baseline))).toEqual(
      rows.map((row) => row[3])
    );
  });

  it('opens a window on the day before its first bucket', () => {
    // The chart's first bucket is today-29; the level it grew from is today-30.
    expect(windowOpenedOn(TODAY, month)).toBe('2026-06-29');
    expect(buildBuckets(TODAY, month)[0].start).toBe('2026-06-30');
  });

  it('tops an axis at a round number, never zero, and keeps a floor that already covers the data', () => {
    const rows: [max: number, floor: number | undefined, top: number][] = [
      // Rounds up through 1, 2, 2.5 and 5 times a power of ten.
      [14, undefined, 20],
      [6, undefined, 10],
      [22, undefined, 25],
      [45, undefined, 50],
      [180, undefined, 200],
      [830, undefined, 1000],
      // An exact round maximum stays.
      [100, undefined, 100],
      // A floor gives a quiet series whole-number ticks.
      [2, 4, 4],
      // Zero would collapse the axis.
      [0, undefined, 1],
      [0, 0, 1]
    ];
    expect(rows.map(([max, floor]) => niceTop(max, floor))).toEqual(rows.map((row) => row[2]));
  });

  it('thins axis labels to the width, keeping the newest slot and at least two', () => {
    const days = buildBuckets(TODAY, month).map((b) => b.start);
    const newest = days.at(-1);

    expect(tickKeys([], 400)).toEqual([]);
    // Every slot when they all fit.
    expect(tickKeys(days.slice(-7), 600)).toEqual(days.slice(-7));
    // Harder on a phone than in a card, always ending on the newest slot.
    const phone = tickKeys(days, 320);
    const card = tickKeys(days, 880);
    expect(phone.length).toBeLessThan(card.length);
    expect([phone.at(-1), card.at(-1)]).toEqual([newest, newest]);
    expect(tickKeys(days, 10)).toHaveLength(2);
  });
});
