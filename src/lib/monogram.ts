/**
 * The letter drawn for a restaurant without a logo or a person without a picture. By code
 * point, so a non-Latin initial stays whole.
 */
export function monogramLetter(name: string): string {
  const first = Array.from(name.trim()).find((ch) => /[\p{L}\p{N}]/u.test(ch));
  return first ? first.toLocaleUpperCase('en-US') : '•';
}
