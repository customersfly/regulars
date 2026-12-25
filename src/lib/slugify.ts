/** The longest slug the rules accept, and so the longest this suggests. */
export const SLUG_MAX_LENGTH = 40;

/**
 * A name as a URL segment: "Main Street Barber" is "main-street-barber". A suggestion only;
 * the form's rules check what is submitted. Shared with the browser, which calls it as an
 * admin types.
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
