import { formatCount, formatPercent } from '#lib/format.js';
import type { Delta, Range } from './series.js';

/** "up 54% on the 30 before", or null with nothing before to compare. */
function comparison(delta: Delta, range: Range): string | null {
  if (delta.ratio === null) return null;
  const before = `the ${range.days} before`;
  const shown = formatPercent(Math.abs(delta.ratio));
  // Compared as shown, so a change that rounds away never reads "up 0%".
  if (shown === formatPercent(0)) return `level with ${before}`;
  return `${delta.ratio > 0 ? 'up' : 'down'} ${shown} on ${before}`;
}

/**
 * A flow's change over the range as one sentence naming its own frame: "108 in the last 30
 * days, up 54% on the 30 before". Never a second signed figure that could clash with the first.
 */
export function changeSentence(delta: Delta, range: Range): string {
  const within = `${formatCount(delta.value)} in the last ${range.label}`;
  const compared = comparison(delta, range);
  return compared ? `${within}, ${compared}` : within;
}

/** The same after a caption that already named the frame: "108, up 54% on the 30 before". */
export function changeAfterFrame(delta: Delta, range: Range): string {
  const compared = comparison(delta, range);
  return compared ? `${formatCount(delta.value)}, ${compared}` : formatCount(delta.value);
}
