/**
 * A name turned into a URL segment — "Main Street Barber" → "main-street-barber".
 *
 * The only slug-suggestion implementation in the app, and it is a *suggestion*
 * only: the server never invents a slug or a partner key, it validates the one
 * submitted (`slugProblem` in `$lib/server/validation`). So this has one job,
 * producing a good starting point that the admin can overwrite, and it lives
 * here because two forms now need it — the restaurant form's slug and the
 * partner sign's key, which are the same kind of segment under the same rules.
 *
 * Framework-free and client-safe, like the other shared modules: it is called
 * as an admin types.
 */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}
