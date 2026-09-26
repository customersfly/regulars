/** The longest slug `slugProblem` accepts, and so the longest this suggests. */
export const SLUG_MAX_LENGTH = 40;

/**
 * A name turned into a URL segment: "Main Street Barber" → "main-street-barber".
 * A suggestion only; the server validates what is submitted (`slugProblem`).
 * Client-safe, since it is called as an admin types.
 */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/, '');
}
