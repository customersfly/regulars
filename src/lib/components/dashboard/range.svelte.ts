import { createContext } from 'svelte';
import { DEFAULT_RANGE, type RangeKey } from '#lib/dashboard/series.js';

/**
 * The Results range, held by the dashboard layout so its control can sit on the band's rail
 * row while the page below reads it. Per visit, never in a shared module: it is one owner's.
 */
export class ResultsRange {
	key = $state<RangeKey>(DEFAULT_RANGE);
}

export const [getResultsRange, setResultsRange] = createContext<ResultsRange>();
