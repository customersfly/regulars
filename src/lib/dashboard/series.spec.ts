import { describe, expect, it } from 'vitest';
import {
  addDays,
  bucketLast,
  bucketSum,
  buildBuckets,
  dayFormat,
  flowDelta,
  HISTORY_DAYS,
  keyFormat,
  levelAt,
  levelDelta,
  niceTop,
  rangeFor,
  tickKeys,
  weekStart,
  windowOpenedOn
} from './series';

// A Wednesday, so week boundaries are visible rather than coincidental.
const TODAY = '2026-07-29';

const day = rangeFor('7d');
const month = rangeFor('30d');
const quarter = rangeFor('90d');

describe('calendar arithmetic', () => {
  it('crosses a month boundary', () => {
    expect(addDays('2026-07-31', 1)).toBe('2026-08-01');
    expect(addDays('2026-08-01', -1)).toBe('2026-07-31');
  });

  it('crosses a leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('adds a day across a spring-forward date, which has only 23 local hours', () => {
    // The reason the whole module works in UTC. In America/New_York this date
    // is 23 hours long, so "+24 hours" from local midnight lands at 01:00 the
    // next day — and any subsequent day-of-month arithmetic is off by one.
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
  });

  it('snaps to Monday, matching Postgres date_trunc(week)', () => {
    expect(weekStart('2026-07-29')).toBe('2026-07-27');
    // Sunday belongs to the week that started six days earlier, not the next one.
    expect(weekStart('2026-08-02')).toBe('2026-07-27');
    expect(weekStart('2026-07-27')).toBe('2026-07-27');
  });
});

describe('buildBuckets', () => {
  it('gives a daily range one bucket per day, ending today', () => {
    const buckets = buildBuckets(TODAY, day);
    expect(buckets).toHaveLength(7);
    expect(buckets[0].start).toBe('2026-07-23');
    expect(buckets.at(-1)!.start).toBe(TODAY);
    // A daily bucket is one day, so start and end are the same day.
    expect(buckets.every((b) => b.start === b.end)).toBe(true);
  });

  it('snaps a weekly range to Mondays and ends with the week in progress', () => {
    const buckets = buildBuckets(TODAY, quarter);
    expect(buckets.every((b) => weekStart(b.start) === b.start)).toBe(true);
    expect(buckets.every((b) => addDays(b.start, 6) === b.end)).toBe(true);
    // 90 days back from Wednesday 2026-07-29 is 2026-05-01, whose Monday is
    // 2026-04-27 — the first bucket reaches back past the window on purpose, so
    // no slot holds a partial week.
    expect(buckets[0].start).toBe('2026-04-27');
    expect(buckets.at(-1)!.start).toBe('2026-07-27');
    expect(buckets).toHaveLength(14);
  });

  it('loads twice the longest range, so every window has one to compare against', () => {
    expect(HISTORY_DAYS).toBe(180);
  });
});

describe('bucketSum', () => {
  it('adds the days inside each bucket', () => {
    const buckets = bucketSum(
      [
        { day: '2026-07-27', value: 10 },
        { day: '2026-07-28', value: 5 },
        { day: TODAY, value: 1 }
      ],
      buildBuckets(TODAY, quarter)
    );
    expect(buckets.at(-1)!.value).toBe(16);
  });

  it('treats a day with no entry as a zero, because for a flow it is one', () => {
    const buckets = bucketSum([{ day: TODAY, value: 3 }], buildBuckets(TODAY, day));
    expect(buckets.map((b) => b.value)).toEqual([0, 0, 0, 0, 0, 0, 3]);
  });

  it('ignores days outside the window rather than folding them into an edge bucket', () => {
    const buckets = bucketSum(
      [
        { day: '2026-01-01', value: 999 },
        { day: TODAY, value: 4 }
      ],
      buildBuckets(TODAY, day)
    );
    expect(buckets.reduce((sum, b) => sum + b.value, 0)).toBe(4);
  });

  it('returns all-zero buckets for a restaurant with no history', () => {
    const buckets = bucketSum([], buildBuckets(TODAY, month));
    expect(buckets).toHaveLength(30);
    expect(buckets.every((b) => b.value === 0)).toBe(true);
  });
});

describe('bucketLast', () => {
  it('carries the last reading forward across days with none', () => {
    const buckets = bucketLast(
      [
        { day: '2026-07-23', value: 100 },
        { day: '2026-07-26', value: 103 }
      ],
      buildBuckets(TODAY, day)
    );
    // 23rd reads 100; 24th and 25th hold it; 26th moves to 103 and holds to today.
    expect(buckets.map((b) => b.value)).toEqual([100, 100, 100, 103, 103, 103, 103]);
  });

  it('takes the last reading of a day when there are several', () => {
    const buckets = bucketLast(
      // toDayMap lets a later entry win, which is the order the query returns.
      [
        { day: TODAY, value: 110 },
        { day: TODAY, value: 114 }
      ],
      buildBuckets(TODAY, day)
    );
    expect(buckets.at(-1)!.value).toBe(114);
  });

  it('opens at the baseline reading from before the window', () => {
    const buckets = bucketLast([], buildBuckets(TODAY, day), 87);
    expect(buckets.every((b) => b.value === 87)).toBe(true);
  });

  it('is null before the first reading, never zero', () => {
    // A zero would claim the restaurant had no reviews then. We simply had not
    // looked yet, and the chart must not invent the difference.
    const buckets = bucketLast([{ day: TODAY, value: 114 }], buildBuckets(TODAY, day));
    expect(buckets.slice(0, 6).every((b) => b.value === null)).toBe(true);
    expect(buckets.at(-1)!.value).toBe(114);
  });

  it('follows a count downwards, since a deleted review really does lower it', () => {
    const buckets = bucketLast(
      [
        { day: '2026-07-27', value: 114 },
        { day: '2026-07-28', value: 113 }
      ],
      buildBuckets(TODAY, day)
    );
    expect(buckets.at(-1)!.value).toBe(113);
  });
});

describe('flowDelta', () => {
  const points = [
    // Previous 7-day window (2026-07-16 … 2026-07-22)
    { day: '2026-07-20', value: 100 },
    // Current 7-day window (2026-07-23 … 2026-07-29)
    { day: '2026-07-25', value: 90 },
    { day: TODAY, value: 60 }
  ];

  it('totals the selected window', () => {
    expect(flowDelta(points, TODAY, day).value).toBe(150);
  });

  it('compares against the same-length window immediately before it', () => {
    expect(flowDelta(points, TODAY, day).ratio).toBeCloseTo(0.5);
  });

  it('reports a decline as a negative ratio rather than hiding it', () => {
    const falling = [
      { day: '2026-07-20', value: 100 },
      { day: TODAY, value: 40 }
    ];
    expect(flowDelta(falling, TODAY, day).ratio).toBeCloseTo(-0.6);
  });

  it('has no ratio when the previous window is empty', () => {
    // Nothing to divide by. "+100%" against zero is an invention, and on a new
    // restaurant every tile would wear one.
    expect(flowDelta([{ day: TODAY, value: 5 }], TODAY, day)).toEqual({ value: 5, ratio: null });
  });

  it('does not let the window before last leak into the comparison', () => {
    const older = [{ day: addDays(TODAY, -20), value: 500 }];
    expect(flowDelta(older, TODAY, day)).toEqual({ value: 0, ratio: null });
  });
});

describe('levelDelta', () => {
  it('measures net new as now minus the window opening, not a sum of readings', () => {
    const points = [
      { day: addDays(TODAY, -7), value: 100 },
      { day: addDays(TODAY, -3), value: 104 },
      { day: TODAY, value: 109 }
    ];
    expect(levelDelta(points, TODAY, day, null)!.value).toBe(9);
  });

  it('walks back to the baseline when the window opened without a reading', () => {
    expect(levelDelta([{ day: TODAY, value: 95 }], TODAY, day, 87)!.value).toBe(8);
  });

  it('is null with a single reading and no baseline — that is a start, not a trend', () => {
    expect(levelDelta([{ day: TODAY, value: 114 }], TODAY, day, null)).toBeNull();
  });

  it('is null with no readings at all', () => {
    expect(levelDelta([], TODAY, day, null)).toBeNull();
  });

  it('compares net new against the previous window when both are known', () => {
    const points = [
      { day: addDays(TODAY, -14), value: 80 },
      { day: addDays(TODAY, -7), value: 90 },
      { day: TODAY, value: 105 }
    ];
    // Gained 15 this week against 10 the week before.
    expect(levelDelta(points, TODAY, day, null)!.ratio).toBeCloseTo(0.5);
  });
});

describe('dayFormat', () => {
  it('formats a bucket in UTC, so a viewer west of Greenwich sees the same day', () => {
    // The bucket dates are UTC midnight. Formatted in a local zone behind UTC
    // this would render "Jul 28" — a whole column mislabelled for anyone in the
    // Americas, which is most of the audience.
    const [bucket] = buildBuckets(TODAY, rangeFor('7d')).slice(-1);
    expect(dayFormat('day').tick(bucket.date)).toBe('Jul 29');
    expect(dayFormat('day').full(bucket.date)).toBe('Wed, Jul 29');
  });

  it('names a weekly bucket by the week it opens, so the grouping is explicit', () => {
    const buckets = buildBuckets(TODAY, quarter);
    expect(dayFormat('week').full(buckets.at(-1)!.date)).toBe('Week of Jul 27');
  });
});

describe('levelAt and windowOpenedOn', () => {
  const points = [
    { day: '2026-07-20', value: 100 },
    { day: '2026-07-26', value: 103 }
  ];

  it('finds the reading on the day itself', () => {
    expect(levelAt(points, '2026-07-26')).toBe(103);
  });

  it('walks back to the most recent earlier reading', () => {
    expect(levelAt(points, '2026-07-25')).toBe(100);
  });

  it('falls back to the baseline before the first reading', () => {
    expect(levelAt(points, '2026-07-10', 87)).toBe(87);
    expect(levelAt(points, '2026-07-10')).toBeNull();
  });

  it('walks back as far as the series goes, however old the reading', () => {
    // The walk is bounded by the data, not by a floor the caller works out. A
    // caller-supplied floor is what once left the previous-window lookup unable
    // to step back even one day.
    expect(levelAt([{ day: '2026-01-02', value: 12 }], TODAY)).toBe(12);
  });

  it('terminates on an empty series instead of walking the calendar', () => {
    expect(levelAt([], TODAY, 5)).toBe(5);
    expect(levelAt([], TODAY)).toBeNull();
  });

  it('opens a window from the day before its first day', () => {
    // The chart's first bucket is today-29; the level it grew *from* is today-30.
    // The two disagreeing by a day is exactly how the tile and the chart under it
    // ended up one review apart.
    expect(windowOpenedOn(TODAY, month)).toBe('2026-06-29');
    expect(buildBuckets(TODAY, month)[0].start).toBe('2026-06-30');
  });

  it('measures the tile delta from the same day the chart opens from', () => {
    const readings = [
      { day: windowOpenedOn(TODAY, day), value: 100 },
      { day: TODAY, value: 108 }
    ];
    const delta = levelDelta(readings, TODAY, day, null)!;
    const opening = levelAt(readings, windowOpenedOn(TODAY, day))!;
    const current = levelAt(readings, TODAY)!;
    expect(delta.value).toBe(current - opening);
  });

  it('still reports a ratio when the previous window opened on a gap', () => {
    // The regression this pair of fixes is about. The previous window opens on
    // `today - 2*days`; with the old caller-supplied floor set to exactly that
    // day, one missing reading there meant no walk-back and a silently absent
    // percentage on the 90-day tile.
    const readings = [
      { day: addDays(TODAY, -16), value: 80 },
      // Nothing on today-14, the day the previous 7-day window opens.
      { day: addDays(TODAY, -7), value: 90 },
      { day: TODAY, value: 105 }
    ];
    expect(levelDelta(readings, TODAY, day, null)!.ratio).toBeCloseTo(0.5);
  });

  it('needs one more day than HISTORY_DAYS to compare the longest range', () => {
    // Why a provider must supply HISTORY_DAYS + 1 days. A series starting the
    // day after has nothing to read on the day the previous window opens.
    const quarter = rangeFor('90d');
    const short = Array.from({ length: HISTORY_DAYS }, (_, i) => ({
      day: addDays(TODAY, -(HISTORY_DAYS - 1 - i)),
      value: 50 + i
    }));
    expect(levelDelta(short, TODAY, quarter, null)!.ratio).toBeNull();

    const full = [{ day: addDays(TODAY, -HISTORY_DAYS), value: 49 }, ...short];
    expect(levelDelta(full, TODAY, quarter, null)!.ratio).not.toBeNull();
  });
});

describe('niceTop', () => {
  it('rounds up to a round number so the top gridline is labelled', () => {
    expect(niceTop(14)).toBe(20);
    expect(niceTop(5)).toBe(5);
    expect(niceTop(6)).toBe(10);
    expect(niceTop(830)).toBe(1000);
    expect(niceTop(180)).toBe(200);
  });

  it('leaves an exact round maximum alone', () => {
    expect(niceTop(100)).toBe(100);
    expect(niceTop(200)).toBe(200);
  });

  it('respects the floor, so a quiet series gets whole-number ticks', () => {
    expect(niceTop(2, 4)).toBe(4);
    expect(niceTop(0, 20)).toBe(20);
  });

  it('never returns zero, which would collapse the axis', () => {
    expect(niceTop(0)).toBe(1);
    expect(niceTop(0, 0)).toBe(1);
  });
});

describe('tickKeys', () => {
  const thirtyDays = buildBuckets(TODAY, month).map((b) => b.start);

  it('labels every slot when they all fit', () => {
    expect(
      tickKeys(
        buildBuckets(TODAY, day).map((b) => b.start),
        600
      )
    ).toHaveLength(7);
  });

  it('thins a 30-slot axis to what the width allows', () => {
    // A half-width card. Thirty labels here is thirty labels on top of each
    // other, which is what LayerChart does if nothing thins them.
    const ticks = tickKeys(thirtyDays, 420);
    expect(ticks.length).toBeLessThanOrEqual(7);
    expect(ticks.length).toBeGreaterThan(2);
  });

  it('thins harder on a phone than in a card', () => {
    expect(tickKeys(thirtyDays, 320).length).toBeLessThan(tickKeys(thirtyDays, 880).length);
  });

  it('always keeps the newest slot', () => {
    for (const width of [200, 320, 420, 880]) {
      expect(tickKeys(thirtyDays, width).at(-1)).toBe(thirtyDays.at(-1));
    }
  });

  it('never asks for fewer than two labels, however narrow', () => {
    expect(tickKeys(thirtyDays, 10).length).toBeGreaterThanOrEqual(2);
  });

  it('handles an empty domain', () => {
    expect(tickKeys([], 400)).toEqual([]);
  });
});

describe('keyFormat', () => {
  it('labels a bucket from its start day, for the bar chart’s band scale', () => {
    // Same UTC pinning as dayFormat, reached through the day string that the
    // band scale can safely use as its domain.
    expect(keyFormat('day').tick('2026-07-29')).toBe('Jul 29');
    expect(keyFormat('week').full('2026-07-27')).toBe('Week of Jul 27');
  });
});
