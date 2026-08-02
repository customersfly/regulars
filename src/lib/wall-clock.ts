// Wall-clock helpers shared by the server and the browser. The server parses
// what a form posted and the editor renders what the server stored; both sides
// must agree on the restaurant's zone or a saved schedule shifts on every
// round trip. Framework-free and Intl-only, like `$lib/dashboard`; the
// zone-aware *parsers* stay in `$lib/server/time.ts`, because only the server
// ever turns a wall clock back into an instant.

/** Valid IANA zone, or 'UTC' when the stored value is unusable — never throws. */
export function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

/** Wall-clock parts of an instant as seen in a timezone. */
export function partsInZone(date: Date, timeZone: string) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const p: Record<string, number> = {};
  for (const part of dtf.formatToParts(date)) {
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
 * An instant as a datetime-local input value — "YYYY-MM-DDTHH:mm" on the wall
 * clock of `timeZone`; `.slice(0, 10)` is the matching date-input value. The
 * inverse of the server-side parsers, so a saved schedule reloads in the
 * editor as exactly the string that was picked.
 */
export function dateTimeLocalInZone(instant: Date, timeZone: string): string {
  const p = partsInZone(instant, safeZone(timeZone));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
