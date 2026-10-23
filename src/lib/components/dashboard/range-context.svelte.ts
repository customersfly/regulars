import { createContext } from 'svelte';
import { DEFAULT_RANGE, type RangeKey } from '#lib/dashboard/series.js';

/**
 * The results range, owned by the owner dashboard's layout so its control can sit
 * on the band's rail row while the results below read it. The demo's page binds
 * its own range to its band's `aside` the same way.
 */
export class ResultsRange {
  key = $state<RangeKey>(DEFAULT_RANGE);
}

export const [getResultsRange, setResultsRange] = createContext<ResultsRange>();
