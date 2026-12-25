import { expect, it } from 'vitest';
import { changeSentence } from './change.ts';
import { bucketSum, buildBuckets, flowDelta, rangeFor } from './series.ts';

// Thursday 2026-07-30 is "today" in the restaurant's zone.
const TODAY = '2026-07-30';

it('groups short ranges by day and ninety days by Monday weeks, ending today', () => {
  const days = buildBuckets(TODAY, rangeFor('7d'));
  expect(days.map((b) => b.start)).toEqual([
    '2026-07-24',
    '2026-07-25',
    '2026-07-26',
    '2026-07-27',
    '2026-07-28',
    '2026-07-29',
    '2026-07-30',
  ]);

  const weeks = buildBuckets(TODAY, rangeFor('90d'));
  expect(weeks.at(-1)).toMatchObject({ start: '2026-07-27', end: '2026-08-02' });
  expect(weeks.every((b) => new Date(`${b.start}T00:00Z`).getUTCDay() === 1)).toBe(true);
  // The first week reaches back to the Monday on or before the range's first day.
  expect(weeks[0].start <= '2026-05-02').toBe(true);

  const points = [
    { day: '2026-07-26', value: 2 }, // Sunday: the week before
    { day: '2026-07-27', value: 3 },
    { day: '2026-07-30', value: 4 },
  ];
  expect(
    bucketSum(points, weeks)
      .slice(-2)
      .map((b) => b.value),
  ).toEqual([2, 7]);
});

it('says a flow’s change against the same length of time before', () => {
  const range = rangeFor('7d');
  const points = [
    { day: '2026-07-20', value: 4 }, // the 7 before
    { day: '2026-07-29', value: 6 },
  ];
  expect(changeSentence(flowDelta(points, TODAY, range), range)).toBe(
    '6 in the last 7 days, up 50% on the 7 before',
  );
  expect(changeSentence(flowDelta(points.slice(1), TODAY, range), range)).toBe(
    '6 in the last 7 days',
  );
});
