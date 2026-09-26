// Wall-clock helpers shared by the server and the browser; the zone-aware
// parsers stay in `$lib/server/time.ts`. This is the one place that hands a
// possibly-invalid zone to Intl: an unusable stored value degrades to UTC
// instead of throwing mid-render.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

// Constructing an Intl.DateTimeFormat is the expensive part, so both are
// cached. Keys are bounded: zones from the restaurant table, options from call-site literals.
const safeZones = new Map<string, string>();
const formats = new Map<string, Intl.DateTimeFormat>();

/** Valid IANA zone, or 'UTC' when the stored value is unusable — never throws. */
export function safeZone(timeZone: string): string {
  let safe = safeZones.get(timeZone);
  if (safe === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      safe = timeZone;
    } catch {
      safe = 'UTC';
    }
    safeZones.set(timeZone, safe);
  }
  return safe;
}

/**
 * An `Intl.DateTimeFormat` pinned to the given zone, so SSR (UTC on workerd)
 * and the viewer's browser render the same thing. A bad stored zone falls back to UTC.
 */
export function zonedDateFormat(
  timeZone: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const zone = safeZone(timeZone);
  const key = `${zone}\0${JSON.stringify(options)}`;
  let dtf = formats.get(key);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone });
    formats.set(key, dtf);
  }
  return dtf;
}

const PARTS: Intl.DateTimeFormatOptions = {
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
};

/** Wall-clock parts of an instant as seen in a timezone. */
export function partsInZone(date: Date, timeZone: string) {
  const p: Record<string, number> = {};
  for (const part of zonedDateFormat(timeZone, PARTS).formatToParts(date)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return p as {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

/**
 * An instant as a datetime-local input value, "YYYY-MM-DDTHH:mm" on the wall
 * clock of `timeZone`; `.slice(0, 10)` is the matching date-input value.
 */
export function dateTimeLocalInZone(instant: Date, timeZone: string): string {
  const p = partsInZone(instant, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
