import { SMS_COUNTRY_CODES } from '$app/env/private';

/**
 * The countries this deployment texts, by calling code. A public form chooses the number, so
 * a number abroad is refused at signup and never texted: international texts cost more and
 * are the usual route for SMS pumping.
 */

/** `SMS_COUNTRY_CODES` as a list; blank or unreadable is 1, the US and Canada. */
export function smsCountryCodes(): string[] {
  const codes = SMS_COUNTRY_CODES.split(',')
    .map((code) => code.trim().replace(/^\+/, ''))
    .filter((code) => /^[1-9]\d{0,2}$/.test(code));
  return codes.length ? codes : ['1'];
}

/** Whether an E.164 number is in a country we text. Calling codes are prefix-free. */
export function textable(e164: string): boolean {
  return smsCountryCodes().some((code) => e164.startsWith(`+${code}`));
}

/** What the signup form says under a number it cannot text. */
export function untextableMessage(): string {
  const codes = smsCountryCodes();
  if (codes.length === 1 && codes[0] === '1') return 'We can only text US and Canadian numbers.';
  const list = new Intl.ListFormat('en', { type: 'disjunction' }).format(
    codes.map((code) => `+${code}`),
  );
  return `We can only text numbers that start with ${list}.`;
}
