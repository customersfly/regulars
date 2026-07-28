/**
 * Page state for the admin lists, held in the URL.
 *
 * The page number lives in the query string rather than component state so that
 * `use:enhance` re-running a load after a form action keeps the admin where they
 * were, and so a page is linkable. No db import — this module is arithmetic.
 */

export const DEFAULT_PER_PAGE = 25;

export interface PageRequest {
  page: number;
  perPage: number;
  offset: number;
}

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  perPage: number;
  pageCount: number;
}

/**
 * Reads `?page=` and clamps anything unusable to 1. A page number past the end
 * is *not* clamped: it yields an empty page with an honest total, which is what
 * lets the pager render correctly rather than silently teleporting the admin to
 * page 1 after a delete.
 */
export function parsePage(url: URL, perPage: number = DEFAULT_PER_PAGE): PageRequest {
  const raw = Number(url.searchParams.get('page'));
  const page = Number.isInteger(raw) && raw >= 1 ? raw : 1;
  return { page, perPage, offset: (page - 1) * perPage };
}

/**
 * Pairs a page of rows with the total behind it.
 *
 * The total always comes from its own `count()` rather than a `count(*) over ()`
 * window: on a page past the end the window function returns no rows and
 * therefore no total, leaving the pager unable to tell an empty restaurant from
 * page 9 of 4.
 */
export function paged<T>(rows: T[], total: number, req: PageRequest): Paged<T> {
  return {
    rows,
    total,
    page: req.page,
    perPage: req.perPage,
    pageCount: Math.max(1, Math.ceil(total / req.perPage))
  };
}
