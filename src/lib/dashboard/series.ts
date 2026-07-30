/**
 * Turning a restaurant's daily history into the buckets a chart draws.
 *
 * No database and no Svelte: the server hands down one point per local day, and
 * everything here — picking a window, grouping it, comparing it with the window
 * before — is arithmetic on those points. That is what makes switching the range
 * instant rather than a round trip, and it is why this file is the one place the
 * calendar rules live for both dashboards.
 *
 * ## Days are strings, not instants
 *
 * A day is `'YYYY-MM-DD'` in the *restaurant's* timezone, decided once by the
 * server. Nothing here ever asks the browser what day it is: an owner in Denver
 * looking at a New York restaurant must see New York's days, and a `Date` built
 * from the viewer's clock would quietly shift every bucket by a day.
 *
 * The arithmetic still needs a Date to add days with, so it uses UTC midnight —
 * `Date.UTC` has no daylight saving, so `addDays` can never land on a 23- or
 * 25-hour day and skip or repeat one. The corollary binds every caller:
 * **a bucket's `date` must be formatted with `timeZone: 'UTC'`**, or a viewer
 * west of Greenwich renders the previous day. `dayFormat` below does that, and
 * exists so no caller has to remember.
 */

/** How a bucket's value is built from the days inside it. */
export type Grain = 'day' | 'week';

export interface Range {
  key: RangeKey;
  /** On the toggle. */
  label: string;
  /** Days in the window, including today. */
  days: number;
  grain: Grain;
  /** Names the comparison window in delta copy: "vs previous 30 days". */
  previousLabel: string;
}

export type RangeKey = '7d' | '30d' | '90d';

/**
 * The three windows an owner can pick, and how each is grouped.
 *
 * Ninety days is grouped by week rather than by day because the alternative is
 * ninety bars in a half-width card, which is a texture rather than a chart. The
 * bucket labels say "Week of …" so the coarser grouping is never a surprise.
 */
export const RANGES: readonly Range[] = [
  { key: '7d', label: '7 days', days: 7, grain: 'day', previousLabel: 'previous 7 days' },
  { key: '30d', label: '30 days', days: 30, grain: 'day', previousLabel: 'previous 30 days' },
  { key: '90d', label: '90 days', days: 90, grain: 'week', previousLabel: 'previous 90 days' }
];

export const DEFAULT_RANGE: RangeKey = '30d';

export function rangeFor(key: RangeKey): Range {
  return RANGES.find((r) => r.key === key) ?? RANGES[1];
}

/** One local day of history, as the server sends it. */
export interface DayPoint {
  /** `'YYYY-MM-DD'` in the restaurant's timezone. */
  day: string;
  value: number;
}

export interface Bucket {
  /**
   * The bucket's first day, at UTC midnight — the chart's x value.
   * Format it with `timeZone: 'UTC'` (see `dayFormat`).
   */
  date: Date;
  /** First day in the bucket, inclusive. */
  start: string;
  /** Last day in the bucket, inclusive. */
  end: string;
  value: number;
}

/**
 * A bucket of a level series, where `null` means "we had taken no reading by
 * then" — distinct from `0`, which would claim the count really was nothing.
 */
export type LevelBucket = Omit<Bucket, 'value'> & { value: number | null };

const DAY_MS = 86_400_000;

/** UTC midnight of a `'YYYY-MM-DD'` day. */
export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** The inverse of `parseDay`. */
export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return formatDay(new Date(parseDay(day).getTime() + n * DAY_MS));
}

/**
 * The Monday of a day's week — the same boundary Postgres `date_trunc('week')`
 * uses, so a week means one thing whether it was grouped here or in SQL.
 */
export function weekStart(day: string): string {
  const date = parseDay(day);
  // getUTCDay is 0 for Sunday, which is the *end* of a Monday-based week.
  const offset = (date.getUTCDay() + 6) % 7;
  return addDays(day, -offset);
}

/**
 * How far back the series reach: the longest range plus an equal-length one
 * behind it for the comparison. Exported so the query and the chart cannot drift
 * apart on how much history is enough.
 *
 * **A provider must supply `HISTORY_DAYS + 1` days**, `today - HISTORY_DAYS`
 * through `today` inclusive. `levelDelta` looks the previous window's opening
 * level up *on* day `today - HISTORY_DAYS`, so a series that starts the day
 * after has nothing to read there and quietly reports no percentage.
 */
export const HISTORY_DAYS = Math.max(...RANGES.map((r) => r.days)) * 2;

/**
 * The buckets covering a range, oldest first, with zero values.
 *
 * Daily ranges are one day each. Weekly ranges are snapped to Monday, so the
 * first bucket may reach back before `days` — a week is a week, and showing a
 * two-day stub in the leftmost slot would read as a collapse rather than a
 * boundary. The last bucket is the week in progress, which is the point: an
 * owner checking in on Wednesday wants to see Wednesday.
 */
export function buildBuckets(today: string, range: Range): Bucket[] {
  const buckets: Bucket[] = [];
  if (range.grain === 'day') {
    for (let i = range.days - 1; i >= 0; i--) {
      const day = addDays(today, -i);
      buckets.push({ date: parseDay(day), start: day, end: day, value: 0 });
    }
    return buckets;
  }

  const first = weekStart(addDays(today, -(range.days - 1)));
  const last = weekStart(today);
  for (let start = first; start <= last; start = addDays(start, 7)) {
    buckets.push({
      date: parseDay(start),
      start,
      end: addDays(start, 6),
      value: 0
    });
  }
  return buckets;
}

/** Days to values, for the lookups below. Later entries win on a duplicate day. */
export function toDayMap(points: readonly DayPoint[]): Map<string, number> {
  return new Map(points.map((p) => [p.day, p.value]));
}

/**
 * Buckets a *flow* — something that happens on a day and is added up, like
 * revenue or signups. A day with no entry contributes nothing, because for a
 * flow an absent day genuinely is a zero.
 */
export function bucketSum(points: readonly DayPoint[], buckets: Bucket[]): Bucket[] {
  const days = toDayMap(points);
  return buckets.map((bucket) => {
    let value = 0;
    for (let day = bucket.start; day <= bucket.end; day = addDays(day, 1)) {
      value += days.get(day) ?? 0;
    }
    return { ...bucket, value };
  });
}

/**
 * Buckets a *level* — a running total that is read rather than accumulated, like
 * a Google review count. Each bucket carries the last reading taken up to and
 * including its final day, so a gap in the readings holds the line flat instead
 * of dropping it to zero.
 *
 * `baseline` is the last reading from *before* the window, and is what makes the
 * left edge honest: without it a chart of a restaurant with 114 reviews and no
 * reading this week would open at zero and appear to have gained 114 overnight.
 * Buckets before the first reading of all are `null`, not `0` — we did not know
 * the count then, and a zero would be a claim we cannot make.
 */
export function bucketLast(
  points: readonly DayPoint[],
  buckets: Bucket[],
  baseline: number | null = null
): LevelBucket[] {
  const days = toDayMap(points);
  let last = baseline;
  return buckets.map((bucket) => {
    for (let day = bucket.start; day <= bucket.end; day = addDays(day, 1)) {
      const reading = days.get(day);
      if (reading !== undefined) last = reading;
    }
    return { ...bucket, value: last };
  });
}

export interface Delta {
  /** The change across the selected window. */
  value: number;
  /**
   * Change against the same-length window before it, as a fraction — `null`
   * when that window is empty, since there is no percentage against nothing and
   * "+100%" would be an invention.
   */
  ratio: number | null;
}

/**
 * A flow's movement: this window's total, and how it compares with the one
 * before. Both windows are the range's full length so the comparison is
 * like-for-like, which is the whole reason `HISTORY_DAYS` is double the longest
 * range.
 */
export function flowDelta(points: readonly DayPoint[], today: string, range: Range): Delta {
  const days = toDayMap(points);
  const total = (from: string, to: string) => {
    let sum = 0;
    for (let day = from; day <= to; day = addDays(day, 1)) sum += days.get(day) ?? 0;
    return sum;
  };

  const current = total(addDays(today, -(range.days - 1)), today);
  const previous = total(addDays(today, -(range.days * 2 - 1)), addDays(today, -range.days));
  return { value: current, ratio: previous > 0 ? (current - previous) / previous : null };
}

/**
 * The last reading at or before `day`, falling back to `baseline`.
 *
 * Walks backwards rather than indexing, because readings are taken roughly daily
 * and any given day may have none.
 *
 * The walk stops at the oldest day the series actually covers, rather than at a
 * floor the caller works out. That is not a tidy-up: the caller's floor used to
 * be `today - HISTORY_DAYS`, which is *exactly* the day the previous window's
 * opening level is looked up on, so that one lookup had no room to walk at all.
 * A single missing reading on that day — one failed Places run — silently turned
 * the 90-day tile's percentage off. Bounding by the data cannot be got wrong,
 * and cannot loop: the series is at most a few hundred days long.
 */
export function levelAt(
  points: readonly DayPoint[] | Map<string, number>,
  day: string,
  baseline: number | null = null
): number | null {
  const days = points instanceof Map ? points : toDayMap(points);
  let oldest: string | undefined;
  for (const key of days.keys()) if (oldest === undefined || key < oldest) oldest = key;
  if (oldest === undefined) return baseline;

  for (let d = day; d >= oldest; d = addDays(d, -1)) {
    const reading = days.get(d);
    if (reading !== undefined) return reading;
  }
  return baseline;
}

/**
 * The day a range's window opens *from* — the day before its first day.
 *
 * A level gained "in the last 30 days" is the reading now minus the reading
 * before those 30 days began, not minus the reading on the first of them. Shared
 * with the review chart so the tile's delta and the chart's climb are the same
 * number; computed in two places they were off by the first day's gain.
 */
export function windowOpenedOn(today: string, range: Range): string {
  return addDays(today, -range.days);
}

/**
 * A level's movement: net new across the window, measured as the reading now
 * minus the reading when the window opened. Not a sum — adding up snapshots of a
 * running total would count the whole history once per reading.
 *
 * `null` when either end is unknown: a restaurant with one reading has a
 * baseline, not a trend, and the dashboard says so rather than showing a zero
 * that reads as "nobody reviewed us".
 */
export function levelDelta(
  points: readonly DayPoint[],
  today: string,
  range: Range,
  baseline: number | null = null
): Delta | null {
  const days = toDayMap(points);

  const current = levelAt(days, today, baseline);
  const start = levelAt(days, windowOpenedOn(today, range), baseline);
  if (current === null || start === null) return null;

  // The previous window opened a further `range.days` back — the oldest day any
  // of this reaches, and the reason a provider must supply `HISTORY_DAYS + 1`
  // days rather than `HISTORY_DAYS`.
  const previous = levelAt(days, addDays(today, -(range.days * 2)), baseline);
  const before = previous === null ? null : start - previous;
  return {
    value: current - start,
    ratio: before !== null && before > 0 ? (current - start - before) / before : null
  };
}

/**
 * Axis and tooltip labels for a bucket.
 *
 * Every formatter is pinned to UTC because a bucket's `date` is UTC midnight —
 * see the note at the top of this file. `short` is the axis tick, `long` names
 * the bucket in full for the tooltip and the table.
 */
export function dayFormat(grain: Grain) {
  const short = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
  const long = new Intl.DateTimeFormat('en-US', {
    weekday: grain === 'day' ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
  return {
    tick: (date: Date) => short.format(date),
    full: (date: Date) => (grain === 'week' ? `Week of ${long.format(date)}` : long.format(date))
  };
}

/**
 * The same labels, keyed by a bucket's `start` day rather than its `date`.
 *
 * The bar chart plots against a band scale, whose domain has to be the day
 * strings: a band scale keys its domain by `toString()`, so feeding it `Date`
 * objects works only by coincidence of how they stringify. The area chart keeps
 * real `Date`s because it wants a time scale that spaces points by how far apart
 * they actually are.
 */
export function keyFormat(grain: Grain) {
  const fmt = dayFormat(grain);
  return {
    tick: (day: string) => fmt.tick(parseDay(day)),
    full: (day: string) => fmt.full(parseDay(day))
  };
}

/**
 * A round number at or above `max`, for the top of a y-axis.
 *
 * Left to itself the axis stops at the last tick below the data, so the highest
 * bar or point sits above every labelled gridline and there is nothing to read
 * its height against. Rounding the domain up to a 1/2/2.5/5 × 10ⁿ step puts a
 * labelled line at the top of the plot instead.
 *
 * `floor` keeps a quiet series honest: without it a chart topping out at 2 gets
 * an axis labelled in half-reviews. A floor that already covers the data is used
 * as given rather than rounded again — the caller picked a round number for the
 * same reason this function exists.
 */
export function niceTop(max: number, floor = 0): number {
  if (max <= floor) return floor > 0 ? floor : 1;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (max <= step * magnitude) return step * magnitude;
  }
  return 10 * magnitude;
}

/** Roughly what one `Jul 29` tick label needs, including the air beside it. */
const TICK_WIDTH = 56;

/**
 * Which of a band scale's slots get an axis label, given the pixels available.
 *
 * Thirty daily bars cannot each carry a date — left alone, the axis renders all
 * thirty on top of one another. The chart cannot know its width until it is laid
 * out, so this is called with the scale and thins against its actual range,
 * which also means one implementation covers the wide card and the phone.
 *
 * Thinning runs from the newest slot backwards so the right edge is always
 * labelled: it is where the eye lands, and an unlabelled one leaves the reader
 * guessing whether the last bar is today.
 */
export function tickKeys(domain: readonly string[], width: number): string[] {
  if (domain.length === 0) return [];
  const max = Math.max(2, Math.floor(width / TICK_WIDTH));
  if (domain.length <= max) return [...domain];
  const step = Math.ceil(domain.length / max);
  const picked: string[] = [];
  for (let i = domain.length - 1; i >= 0; i -= step) picked.unshift(domain[i]);
  return picked;
}
