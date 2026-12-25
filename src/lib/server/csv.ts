import { partsInZone } from '#lib/wall-clock.js';

/**
 * CSV for the console's exports. Which columns leave is the caller's decision, and never a
 * token: `customer.unsubscribe_token` and `offer.token` are live credentials.
 */

/** One quoted cell. A leading = + - @ tab or CR gets a quote so a spreadsheet reads text, not a formula. */
export function csvCell(value: string): string {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${guarded.replaceAll('"', '""')}"`;
}

/** An ISO UTC instant, or an empty cell: consent times are audit evidence. */
export const csvUtc = (value: Date | null): string => value?.toISOString() ?? '';

/** "YYYY-MM-DD HH:MM:SS" on the restaurant's wall clock, or an empty cell. */
export function csvLocal(value: Date | null, timeZone: string): string {
  if (!value) return '';
  const p = partsInZone(value, timeZone);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${two(p.month)}-${two(p.day)} ${two(p.hour)}:${two(p.minute)}:${two(p.second)}`;
}

export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/** The whole file at once: an export is bounded by one restaurant's history. */
export function csvResponse(filename: string, rows: string[][]): Response {
  return new Response(toCsv(rows), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  });
}
