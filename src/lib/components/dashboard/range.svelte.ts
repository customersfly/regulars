import { createContext } from 'svelte';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { DEFAULT_RANGE, RANGES, type RangeKey } from '#lib/dashboard/series.js';

const KEYS: ReadonlySet<string> = new Set(RANGES.map((r) => r.key));

/** The range a Results URL asks for (`?range=7d`), or the default for a missing or unknown one. */
export function rangeParam(url: { searchParams: { get(name: string): string | null } }): RangeKey {
  const asked = url.searchParams.get('range');
  return asked !== null && KEYS.has(asked) ? (asked as RangeKey) : DEFAULT_RANGE;
}

/**
 * The Results range, held by the dashboard layout so its control can sit on the band's rail
 * row while the page below reads it. It lives in the URL, so a reload or a shared link keeps
 * it; the default is left out. Set with a shallow replace: nothing reloads, no history entry.
 */
export class ResultsRange {
  get key(): RangeKey {
    return rangeParam(page.shallow?.url ?? page.url);
  }

  set key(next: RangeKey) {
    const url = new URL((page.shallow?.url ?? page.url).href);
    if (next === DEFAULT_RANGE) url.searchParams.delete('range');
    else url.searchParams.set('range', next);
    void goto(url, { shallow: true, replace: true, state: page.state });
  }
}

export const [getResultsRange, setResultsRange] = createContext<ResultsRange>();
