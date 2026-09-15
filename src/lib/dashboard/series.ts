/**
 * Turning a restaurant's daily history into the buckets a chart draws. Framework-free.
 *
 * A day is `'YYYY-MM-DD'` in the restaurant's timezone, decided by the server;
 * nothing here asks the browser what day it is. Date arithmetic uses UTC
 * midnight so DST can never skip or repeat a day, which means a bucket's `date`
 * must be formatted with `timeZone: 'UTC'` (`dayFormat` does).
 */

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

/** The three windows an owner can pick, and how each is grouped. */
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
  /** The bucket's first day at UTC midnight. Format it with `timeZone: 'UTC'`. */
  date: Date;
  /** First day in the bucket, inclusive. */
  start: string;
  /** Last day in the bucket, inclusive. */
  end: string;
  value: number;
}

/** A bucket of a level series; `null` means no reading had been taken by then, not `0`. */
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

/** The Monday of a day's week, the same boundary as Postgres `date_trunc('week')`. */
export function weekStart(day: string): string {
  const date = parseDay(day);
  // getUTCDay is 0 for Sunday, the end of a Monday-based week.
  const offset = (date.getUTCDay() + 6) % 7;
  return addDays(day, -offset);
}

/**
 * The longest range plus an equal window behind it for the comparison. A
 * provider must supply `HISTORY_DAYS + 1` days, `today - HISTORY_DAYS` inclusive:
 * `levelDelta` reads the previous window's opening level on that day, and a
 * series one day short quietly reports no percentage.
 */
export const HISTORY_DAYS = Math.max(...RANGES.map((r) => r.days)) * 2;

/**
 * The buckets covering a range, oldest first, with zero values. Weekly ranges
 * snap to Monday, so the first bucket may reach back before `days`, and the
 * last is the week in progress.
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

/** Buckets a flow (something added up per day, like signups); an absent day is a zero. */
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
 * Buckets a level (a running total read rather than accumulated, like a review
 * count): each bucket carries the last reading up to its final day. `baseline`
 * is the last reading from before the window; buckets before any reading are `null`.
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
  /** Change against the same-length window before, as a fraction; `null` when that window is empty. */
  ratio: number | null;
}

/** A flow's movement: this window's total, compared with the same-length window before. */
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
 * The last reading at or before `day`, falling back to `baseline`. The walk is
 * bounded by the oldest day in the data, not a caller-supplied floor: a floor
 * at `today - HISTORY_DAYS` leaves the previous window's lookup no room to walk.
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
 * The day before a range's first day. A level gained "in the last 30 days" is
 * measured from the reading before they began; shared with the review chart so
 * the tile's delta and the chart's climb are one number.
 */
export function windowOpenedOn(today: string, range: Range): string {
  return addDays(today, -range.days);
}

/**
 * A level's movement: the reading now minus the reading when the window opened.
 * `null` when either end is unknown.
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

  // The oldest day any of this reaches: why a provider owes `HISTORY_DAYS + 1` days.
  const previous = levelAt(days, addDays(today, -(range.days * 2)), baseline);
  const before = previous === null ? null : start - previous;
  return {
    value: current - start,
    ratio: before !== null && before > 0 ? (current - start - before) / before : null
  };
}

/** Axis and tooltip labels for a bucket. Pinned to UTC because a bucket's `date` is UTC midnight. */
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
 * The same labels keyed by a bucket's `start` day: the bar chart's band scale
 * keys its domain by `toString()`, so it is fed day strings, not `Date`s.
 */
export function keyFormat(grain: Grain) {
  const fmt = dayFormat(grain);
  return {
    tick: (day: string) => fmt.tick(parseDay(day)),
    full: (day: string) => fmt.full(parseDay(day))
  };
}

/**
 * A round number (1/2/2.5/5 × 10ⁿ) at or above `max`, for the top of a y-axis.
 * A `floor` that already covers the data is used as given, not rounded again.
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
 * Which of a band scale's slots get an axis label in the pixels available.
 * Thins from the newest slot backwards so the right edge is always labelled.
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
