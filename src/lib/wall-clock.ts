// Wall-clock helpers shared by the server and the browser; the zone-aware parsers are in
// `#lib/server/time.ts`. The one place that hands a stored zone to Intl: an unusable value
// degrades to UTC rather than throwing mid-render.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

// Building an Intl.DateTimeFormat is the expensive part. Keys are bounded: zones from the
// restaurant table, options from source.
const safeZones = new Map<string, string>();
const formats = new Map<string, Intl.DateTimeFormat>();

/** A valid IANA zone, or 'UTC' when the stored value is unusable. Never throws. */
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

/** A format pinned to a zone, so the server (UTC on workerd) and the browser agree. */
export function zonedDateFormat(
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const zone = safeZone(timeZone);
  const key = `${zone}\0${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone });
    formats.set(key, format);
  }
  return format;
}

/** The ways a page dates something: "Dec 6, 2026", "Dec 6, 5:30 PM", "Sun, Dec 6, 5:30 PM". */
export const DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
export const DAY_TIME: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};
export const WEEKDAY_TIME: Intl.DateTimeFormatOptions = { weekday: 'short', ...DAY_TIME };

/** An hour of the day as copy says it: 9 is "9am", 21 is "9pm". */
export function clockHour(hour: number): string {
  return `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
}

const PARTS: Intl.DateTimeFormatOptions = {
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
};

export interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** The wall-clock parts of an instant as seen in a zone. */
export function partsInZone(date: Date, timeZone: string): WallClock {
  const parts: Record<string, number> = {};
  for (const part of zonedDateFormat(timeZone, PARTS).formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts as unknown as WallClock;
}

/** An instant as a datetime-local value ("YYYY-MM-DDTHH:mm") on the zone's wall clock. */
export function dateTimeLocalInZone(instant: Date, timeZone: string): string {
  const p = partsInZone(instant, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
