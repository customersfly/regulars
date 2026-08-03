/**
 * CSV serialization for the admin exports.
 *
 * Everything here is deliberately dumb: a `string[][]` in, a `Response` out.
 * Deciding *which* columns an export contains is the caller's job, and it is a
 * decision with teeth — `customer.unsubscribeToken` and `offer.token` are live
 * credentials, and an export is the one place they would leave the building in
 * bulk. See the column lists in `customers.ts` and `redemptions.ts`.
 */

import { dateInZone, dateTimeInZone } from './time';

/**
 * Quotes a value for CSV. Every field is quoted rather than only the ones that
 * need it — and a leading =, +, - or @ is prefixed with a quote, so a
 * spreadsheet treats a crafted name as text instead of a formula.
 */
export function csvCell(value: string): string {
  const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${guarded.replaceAll('"', '""')}"`;
}

/**
 * An ISO UTC timestamp, or an empty cell for a null one.
 *
 * Right for instants with no restaurant to belong to (the leads export) and
 * for audit evidence like consent timestamps, where the unambiguous `Z` is the
 * point. Wrong for anything the owner reads as a calendar date in their own
 * zone — offer expiries are stored as the last millisecond of a *local* day,
 * so the UTC instant usually prints the day after the one the owner picked.
 * Those columns use `csvLocalDate`/`csvLocalDateTime` instead.
 */
export function csvDate(value: Date | null): string {
  return value?.toISOString() ?? '';
}

/** The calendar date in the restaurant's zone, or an empty cell. */
export function csvLocalDate(value: Date | null, timeZone: string): string {
  return value ? dateInZone(value, timeZone) : '';
}

/** Local wall-clock date and time in the restaurant's zone, or an empty cell. */
export function csvLocalDateTime(value: Date | null, timeZone: string): string {
  return value ? dateTimeInZone(value, timeZone) : '';
}

/**
 * Buffers the whole file rather than streaming it. An export is bounded by one
 * restaurant's history and is read by a human opening a spreadsheet, so the
 * complexity of a ReadableStream buys nothing here.
 */
export function csvResponse(filename: string, rows: string[][]): Response {
  return new Response(rows.map((row) => row.map(csvCell).join(',')).join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`
    }
  });
}
