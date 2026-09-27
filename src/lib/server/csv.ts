/**
 * CSV serialization for the admin exports. Which columns an export contains is
 * the caller's decision: `customer.unsubscribeToken` and `offer.token` are live
 * credentials and must not leave in bulk.
 */

import { error } from '@sveltejs/kit';
import { dateTimeInZone } from './time';

/**
 * Quotes a value for CSV. A leading =, +, -, @, tab or carriage return is
 * prefixed with a quote so a spreadsheet treats it as text, not a formula.
 */
export function csvCell(value: string): string {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${guarded.replaceAll('"', '""')}"`;
}

/**
 * An ISO UTC timestamp, or an empty cell. For audit evidence and instants with
 * no restaurant; anything read as a local calendar date uses
 * `csvLocalDateTime` instead, or it prints a day off.
 */
export function csvDate(value: Date | null): string {
  return value?.toISOString() ?? '';
}

/** Local wall-clock date and time in the restaurant's zone, or an empty cell. */
export function csvLocalDateTime(value: Date | null, timeZone: string): string {
  return value ? dateTimeInZone(value, timeZone) : '';
}

/** Buffers the whole file: an export is bounded by one restaurant's history. */
export function csvResponse(filename: string, rows: string[][]): Response {
  return new Response(rows.map((row) => row.map(csvCell).join(',')).join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`
    }
  });
}

/**
 * The demo is never exported: its guests are real people, purged after a week,
 * and a CSV is the one path by which that data would outlive the purge.
 */
export function refuseDemoExport<T extends { isDemo: boolean }>(rest: T): T {
  if (rest.isDemo) error(403, 'The demo restaurant is excluded from exports.');
  return rest;
}
