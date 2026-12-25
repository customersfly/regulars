import { partsInZone } from '#lib/wall-clock.js';

/** CSV for the console's exports. The caller picks the columns, never a token: see `admin-lists.ts`. */

/** One quoted cell. A leading = + - @ tab or CR gets a quote so a spreadsheet reads text, not a formula. */
function csvCell(value: string): string {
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

/** The whole file at once: an export is bounded by one restaurant's history. */
export function csvResponse(filename: string, rows: string[][]): Response {
  const body = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  // The byte order mark: without it Excel opens a saved CSV in the system code page.
  return new Response(`\uFEFF${body}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  });
}
