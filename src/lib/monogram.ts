/**
 * The letter a restaurant without a logo is shown under: the first letter or
 * digit of its name, upper-cased. Shared and framework-free because the same
 * badge appears on the signup page (a component) and in every guest email
 * (server templates), and the owner is told the two match — so there must be
 * one answer to "which letter", not two. Iterates by code point so an accented
 * or non-Latin initial is kept whole; falls back to a bullet for a name with
 * neither, which the form does not allow but nothing else stops. People drawn
 * under an initial (guests, owners, leads, the account menu) take it from here too.
 */
export function monogramLetter(name: string): string {
  const first = Array.from(name.trim()).find((ch) => /[\p{L}\p{N}]/u.test(ch));
  return first ? first.toLocaleUpperCase('en-US') : '•';
}
