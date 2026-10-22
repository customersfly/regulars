import { formatCount, formatPercent } from '#lib/format.js';
import type { Delta, Range } from '#lib/dashboard/series.js';

/** "up 54% on the 30 before", or null when there is nothing before to compare with. */
function comparison(delta: Delta, range: Range): string | null {
  if (delta.ratio === null) return null;
  const before = `the ${range.days} before`;
  if (delta.ratio > 0) return `up ${formatPercent(delta.ratio)} on ${before}`;
  if (delta.ratio < 0) return `down ${formatPercent(-delta.ratio)} on ${before}`;
  return `level with ${before}`;
}

/**
 * A flow's change over the selected range, in one sentence that names its own
 * time frame: "108 in the last 30 days, up 54% on the 30 before". Never a second
 * signed number that could clash with the first.
 */
export function changeSentence(delta: Delta, range: Range): string {
  const compared = comparison(delta, range);
  const within = `${formatCount(delta.value)} in the last ${range.label}`;
  return compared ? `${within}, ${compared}` : within;
}

/** The same, after a caption that has already named the frame: "108, up 54% on the 30 before". */
export function changeAfterFrame(delta: Delta, range: Range): string {
  const compared = comparison(delta, range);
  return compared ? `${formatCount(delta.value)}, ${compared}` : formatCount(delta.value);
}
