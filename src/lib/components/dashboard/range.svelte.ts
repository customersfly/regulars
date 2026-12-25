import { createContext } from 'svelte';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { DEFAULT_RANGE, RANGES, type RangeKey } from '#lib/dashboard/series.js';

/**
 * The Results range, held by the dashboard layout so its control can sit on the band's rail
 * row while the page below reads it. It lives in the URL, so a reload or a shared link keeps
 * it; the default is left out. Set with a shallow replace: nothing reloads, no history entry.
 */
export class ResultsRange {
  get key(): RangeKey {
    // Typed by anyone, so an unknown value reads as the default.
    const asked = (page.shallow?.url ?? page.url).searchParams.get('range');
    return RANGES.find((r) => r.key === asked)?.key ?? DEFAULT_RANGE;
  }

  set key(next: RangeKey) {
    const url = new URL((page.shallow?.url ?? page.url).href);
    if (next === DEFAULT_RANGE) url.searchParams.delete('range');
    else url.searchParams.set('range', next);
    void goto(url, { shallow: true, replace: true, state: page.state });
  }
}

export const [getResultsRange, setResultsRange] = createContext<ResultsRange>();
