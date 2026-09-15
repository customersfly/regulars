/** Page state for the admin lists, held in the URL so a re-run load keeps the admin where they were. */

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

/** Reads `?page=`, clamping unusable values to 1. A page past the end is not clamped: it yields an empty page. */
export function parsePage(url: URL, perPage: number = DEFAULT_PER_PAGE): PageRequest {
  const raw = Number(url.searchParams.get('page'));
  const page = Number.isInteger(raw) && raw >= 1 ? raw : 1;
  return { page, perPage, offset: (page - 1) * perPage };
}

/**
 * Pairs a page of rows with the total behind it. The total comes from its own
 * `count()`, not a `count(*) over ()` window, which returns no rows past the end.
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
