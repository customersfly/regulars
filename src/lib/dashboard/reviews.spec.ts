import { expect, it } from 'vitest';
import { reviewChart } from './reviews.ts';
import { rangeFor } from './series.ts';

const TODAY = '2026-07-30';
const range = rangeFor('7d'); // opens the day before 2026-07-24

it('charts net new reviews from the opening level, carrying it over days without a reading', () => {
  const chart = reviewChart({
    today: TODAY,
    range,
    points: [
      { day: '2026-07-20', value: 100 },
      { day: '2026-07-25', value: 103 },
      { day: '2026-07-28', value: 102 }, // a review deleted
    ],
    baseline: null,
    hasReadings: true,
  });
  expect(chart.kind === 'chart' && chart.buckets.map((b) => b.value)).toEqual([
    0, 3, 3, 3, 2, 2, 2,
  ]);
});

it('opens from the reading before the history when the window has none of its own', () => {
  const chart = reviewChart({
    today: TODAY,
    range,
    points: [{ day: '2026-07-29', value: 52 }],
    baseline: 50,
    hasReadings: true,
  });
  expect(chart.kind === 'chart' && chart.buckets.at(-1)?.value).toBe(2);
});

it('charts nothing without an opening level, without readings, or without movement', () => {
  const base = { today: TODAY, range, baseline: null, hasReadings: true };
  expect(reviewChart({ ...base, points: [{ day: '2026-07-26', value: 9 }] }).kind).toBe(
    'no-baseline',
  );
  expect(reviewChart({ ...base, points: [], hasReadings: false }).kind).toBe('no-readings');
  expect(reviewChart({ ...base, points: [{ day: '2026-07-01', value: 9 }] }).kind).toBe(
    'no-change',
  );
});
