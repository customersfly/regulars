/** The origin every rendered link carries in tests: `.env.test`'s ORIGIN. */
export const ORIGIN = 'https://test.local';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** `ms` before `from` (now by default), as a Date. */
export function ago(ms: number, from: Date | number = Date.now()): Date {
  return new Date(+from - ms);
}

/** `ms` after `from` (now by default), as a Date. */
export function ahead(ms: number, from: Date | number = Date.now()): Date {
  return new Date(+from + ms);
}
