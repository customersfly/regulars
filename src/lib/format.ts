// How the product writes a figure, everywhere: counts grouped ("1,234") and
// shares as whole percents ("37%"). Pinned to en-US, never the reader's locale.

const COUNT = new Intl.NumberFormat('en-US');
const PERCENT = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

export const formatCount = (n: number): string => COUNT.format(n);

/** A share from 0 to 1, as a whole percent. */
export const formatPercent = (share: number): string => PERCENT.format(share);
