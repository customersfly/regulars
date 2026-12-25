/**
 * The letter a restaurant without a logo, or a person without a picture, is drawn
 * under: the first letter or digit of the name, upper-cased. Shared by the screens
 * and the emails so there is one answer to "which letter". Iterates by code point,
 * so an accented or non-Latin initial stays whole.
 */
export function monogramLetter(name: string): string {
  const first = Array.from(name.trim()).find((ch) => /[\p{L}\p{N}]/u.test(ch));
  return first ? first.toLocaleUpperCase('en-US') : '•';
}
