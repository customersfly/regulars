import { DAY_MS } from '#lib/wall-clock.js';

/**
 * A restaurant's daily history as the buckets a chart draws. A day is `YYYY-MM-DD` in the
 * restaurant's zone, decided by the server; nothing here asks the browser what day it is.
 * Arithmetic runs on UTC midnights, so daylight saving never skips or repeats a day, and a
 * bucket's day is formatted in UTC for the same reason.
 */

export type Grain = 'day' | 'week';
export type RangeKey = '7d' | '30d' | '90d';

export interface Range {
  key: RangeKey;
  label: string;
  days: number;
  grain: Grain;
}

/** The windows an owner can pick. Ninety days groups by week, shorter ranges by day. */
export const RANGES: readonly Range[] = [
  { key: '7d', label: '7 days', days: 7, grain: 'day' },
  { key: '30d', label: '30 days', days: 30, grain: 'day' },
  { key: '90d', label: '90 days', days: 90, grain: 'week' },
];

export const DEFAULT_RANGE: RangeKey = '30d';

export const rangeFor = (key: RangeKey): Range => RANGES.find((r) => r.key === key) ?? RANGES[1];

/**
 * Days of history the server sends: the longest range and the same again before it, so every
 * range has the window it is compared with.
 */
export const HISTORY_DAYS = Math.max(...RANGES.map((r) => r.days)) * 2;

/** One local day of a series, as the server sends it. */
export interface DayPoint {
  day: string;
  value: number;
}

export interface Bucket {
  /** First and last day in the bucket, inclusive. */
  start: string;
  end: string;
  value: number;
}

/** A bucket of a level: null before any reading, which is not the same as zero. */
export type LevelBucket = Omit<Bucket, 'value'> & { value: number | null };

export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(day: string, n: number): string {
  return new Date(parseDay(day).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of a day's week, the boundary Postgres `date_trunc('week')` uses. */
function weekStart(day: string): string {
  return addDays(day, -((parseDay(day).getUTCDay() + 6) % 7));
}

/**
 * The empty buckets of a range ending today, oldest first. Weekly buckets snap to Monday, so
 * the first may reach back before the range and the last is the week in progress.
 */
export function buildBuckets(today: string, range: Range): Bucket[] {
  const step = range.grain === 'day' ? 1 : 7;
  const first =
    range.grain === 'day'
      ? addDays(today, -(range.days - 1))
      : weekStart(addDays(today, -(range.days - 1)));
  const buckets: Bucket[] = [];
  for (let start = first; start <= today; start = addDays(start, step)) {
    buckets.push({ start, end: addDays(start, step - 1), value: 0 });
  }
  return buckets;
}

const byDay = (points: readonly DayPoint[]) => new Map(points.map((p) => [p.day, p.value]));

function sumDays(days: Map<string, number>, from: string, to: string): number {
  let sum = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) sum += days.get(day) ?? 0;
  return sum;
}

/** Buckets a flow, something added up per day (signups); a missing day is a zero. */
export function bucketSum(points: readonly DayPoint[], buckets: readonly Bucket[]): Bucket[] {
  const days = byDay(points);
  return buckets.map((b) => ({ ...b, value: sumDays(days, b.start, b.end) }));
}

/**
 * Buckets a level, a total read rather than added up (a review count): each bucket carries
 * the last reading up to its last day, so a day without a reading keeps the level before it.
 */
export function bucketLast(
  points: readonly DayPoint[],
  buckets: readonly Bucket[],
  opening: number | null,
): LevelBucket[] {
  const days = byDay(points);
  let last = opening;
  return buckets.map((b) => {
    for (let day = b.start; day <= b.end; day = addDays(day, 1)) last = days.get(day) ?? last;
    return { ...b, value: last };
  });
}

/** The last reading (points oldest first) on or before `day`, else `baseline`. */
export function levelAt(points: readonly DayPoint[], day: string, baseline: number | null) {
  let level = baseline;
  for (const p of points) if (p.day <= day) level = p.value;
  return level;
}

export interface Delta {
  /** The total across the selected range. */
  value: number;
  /** Against the same length of time before it, as a fraction; null when that was empty. */
  ratio: number | null;
}

/** A flow's total over the range, compared with the range before it. */
export function flowDelta(points: readonly DayPoint[], today: string, range: Range): Delta {
  const days = byDay(points);
  const current = sumDays(days, addDays(today, -(range.days - 1)), today);
  const previous = sumDays(
    days,
    addDays(today, -(range.days * 2 - 1)),
    addDays(today, -range.days),
  );
  return { value: current, ratio: previous > 0 ? (current - previous) / previous : null };
}

/** Axis and tooltip labels for a bucket's first day, formatted in UTC like the arithmetic. */
export function dayFormat(grain: Grain) {
  const short = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const long = new Intl.DateTimeFormat('en-US', {
    weekday: grain === 'day' ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return {
    tick: (day: string) => short.format(parseDay(day)),
    full: (day: string) => (grain === 'week' ? 'Week of ' : '') + long.format(parseDay(day)),
  };
}

/** A round number (1, 2, 2.5 or 5 × 10ⁿ) at or above `max`, for the top of an axis. */
export function niceTop(max: number, floor = 0): number {
  if (max <= floor) return floor || 1;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 2.5, 5, 10].find((step) => max <= step * magnitude) ?? 10) * magnitude;
}

/** Roughly what one "Jul 29" label needs, with the air beside it. */
const TICK_WIDTH = 56;

/** Which slots get an axis label in `width` pixels, thinned from the newest backwards. */
export function tickKeys(domain: readonly string[], width: number): string[] {
  const max = Math.max(2, Math.floor(width / TICK_WIDTH));
  if (domain.length <= max) return [...domain];
  const step = Math.ceil(domain.length / max);
  return domain.filter((_, i) => (domain.length - 1 - i) % step === 0);
}
