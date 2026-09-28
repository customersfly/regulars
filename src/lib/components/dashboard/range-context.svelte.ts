import { createContext } from 'svelte';
import { DEFAULT_RANGE, type RangeKey } from '$lib/dashboard/series';

/**
 * The results range, owned by the owner dashboard's layout so its control can sit
 * on the band's rail row while the results below read it. The demo has no band
 * and keeps the range inside `results.svelte`.
 */
export class ResultsRange {
  key = $state<RangeKey>(DEFAULT_RANGE);
}

export const [getResultsRange, setResultsRange] = createContext<ResultsRange>();
