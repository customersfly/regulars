import { expect, it } from 'vitest';
import { rangeFor } from './series.ts';
import { sourceRows } from './sources.ts';
import type { SourceStats } from './stats.ts';

const TODAY = '2026-07-30';
const range = rangeFor('7d');
const source = (
  kind: SourceStats['kind'],
  day: string | null,
  extra: Partial<SourceStats> = {},
): SourceStats => ({
  id: kind === 'direct' ? null : kind,
  kind,
  name: kind,
  retired: false,
  signups: day ? [{ day, value: 2 }] : [],
  used: day ? [{ day, value: 1 }] : [],
  ...extra,
});

it('breaks signups down when a partner code exists or a referral landed in the range', () => {
  const direct = source('direct', '2026-07-29');
  expect(sourceRows([direct, source('referral', '2026-06-01')], TODAY, range)).toEqual([]);
  expect(
    sourceRows([direct, source('referral', '2026-07-28')], TODAY, range).map((r) => [
      r.key,
      r.signups,
    ]),
  ).toEqual([
    ['direct', 2],
    ['referral', 2],
  ]);
  const rows = sourceRows([direct, source('partner', null)], TODAY, range);
  expect(rows.map((r) => [r.key, r.signups, r.rate])).toEqual([
    ['direct', 2, 0.5],
    ['partner', 0, null],
  ]);
});

it('lists the sources with the most signups in the range first', () => {
  const busy = source('partner', '2026-07-29', {
    id: 'busy',
    signups: [{ day: '2026-07-29', value: 5 }],
  });
  const rows = sourceRows(
    [source('direct', '2026-07-29'), source('partner', null), busy],
    TODAY,
    range,
  );
  expect(rows.map((r) => r.key)).toEqual(['busy', 'direct', 'partner']);
});

it('leaves out a retired partner with no signups in the range', () => {
  const retired = source('partner', '2026-05-01', { retired: true });
  expect(sourceRows([source('direct', '2026-07-29'), retired], TODAY, range)).toEqual([]);
});
