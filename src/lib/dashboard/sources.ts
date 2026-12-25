import type { SourceStats } from './stats.js';
import { flowDelta, type Range } from './series.js';

export interface SourceRow {
  key: string;
  name: string;
  retired: boolean;
  signups: number;
  used: number;
  rate: number | null;
}

/**
 * "Signups by source" for the range, or none: shown when the restaurant has a partner code or
 * referred signups inside the range, since one source is not a breakdown. Referrals and a
 * retired partner appear only with signups in the range; "used" is by the day the guest joined.
 */
export function sourceRows(
  sources: readonly SourceStats[],
  today: string,
  range: Range,
): SourceRow[] {
  const rows = sources.map((source) => {
    // The range's own days, not its week buckets, so the totals match the tiles.
    const signups = flowDelta(source.signups, today, range).value;
    const used = flowDelta(source.used, today, range).value;
    return { source, signups, used, rate: signups > 0 ? used / signups : null };
  });
  const live = rows.filter(
    ({ source, signups }) =>
      source.kind === 'direct' || signups > 0 || (source.kind === 'partner' && !source.retired),
  );
  const breakdown = live.some(({ source }) => source.kind !== 'direct');
  return breakdown
    ? live
        .map(({ source, ...counts }) => ({
          key: source.id ?? 'direct',
          name: source.name,
          retired: source.retired,
          ...counts,
        }))
        // Largest first; a tie keeps the order the sources came in.
        .sort((a, b) => b.signups - a.signups)
    : [];
}
