// How the product writes a figure: counts grouped ("1,234"), shares as whole percents
// ("37%"). Pinned to en-US, never the reader's locale, so server and browser agree.

const COUNT = new Intl.NumberFormat('en-US');
const PERCENT = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

export const formatCount = (n: number): string => COUNT.format(n);

/** A share from 0 to 1, as a whole percent. */
export const formatPercent = (share: number): string => PERCENT.format(share);

/** A count and its noun, for nouns that take an s: "1 reminder", "1,204 reminders". */
export const countOf = (n: number, noun: string): string =>
  `${formatCount(n)} ${noun}${n === 1 ? '' : 's'}`;

/** "a", "a and b", "a, b and c". */
export const listAnd = (parts: readonly string[]): string => listWith(parts, 'and');

/** "a", "a or b", "a, b or c". */
export const listOr = (parts: readonly string[]): string => listWith(parts, 'or');

function listWith(parts: readonly string[], conjunction: string): string {
  return parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} ${conjunction} ${parts.at(-1)}`
    : (parts[0] ?? '');
}

/**
 * An IANA zone as a person says it, by its city: "America/New_York" is "New York time".
 * Never the identifier itself, which is for the operator's picker and the database.
 */
export function zoneLabel(zone: string): string {
  if (zone === 'UTC' || zone === 'Etc/UTC') return 'UTC';
  const city = zone.split('/').at(-1)?.replaceAll('_', ' ') ?? zone;
  return `${city} time`;
}

/**
 * A stored E.164 number as a person reads it: "+16175551933" is "(617) 555-1933".
 * North American numbers only; anything else comes back as stored.
 */
export function formatPhone(e164: string): string {
  const nanp = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return nanp ? `(${nanp[1]}) ${nanp[2]}-${nanp[3]}` : e164;
}
