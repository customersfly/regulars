import { describe, expect, it } from 'vitest';
import { DEFAULT_PER_PAGE, paged, parsePage } from './paging';

const url = (search: string) => new URL(`https://test.local/admin/x${search}`);

describe('parsePage', () => {
  it('defaults to the first page when nothing is asked for', () => {
    expect(parsePage(url(''))).toEqual({ page: 1, perPage: DEFAULT_PER_PAGE, offset: 0 });
  });

  it('computes the offset from the page', () => {
    expect(parsePage(url('?page=3'))).toEqual({ page: 3, perPage: 25, offset: 50 });
  });

  it.each(['?page=0', '?page=-2', '?page=abc', '?page=', '?page=1.5', '?page=NaN'])(
    'clamps %s to the first page',
    (search) => {
      expect(parsePage(url(search)).page).toBe(1);
    }
  );

  it('does NOT clamp a page past the end', () => {
    // Deliberate: an out-of-range page has to render as an empty page with an
    // honest total, or a delete on the last page silently teleports the admin
    // back to page one.
    expect(parsePage(url('?page=999')).page).toBe(999);
  });

  it('accepts a caller-chosen page size', () => {
    expect(parsePage(url('?page=2'), 10)).toEqual({ page: 2, perPage: 10, offset: 10 });
  });
});

describe('paged', () => {
  it('reports the page it was given alongside the total behind it', () => {
    const result = paged(['a', 'b'], 57, { page: 2, perPage: 25, offset: 25 });
    expect(result).toEqual({ rows: ['a', 'b'], total: 57, page: 2, perPage: 25, pageCount: 3 });
  });

  it('never reports fewer than one page, so the pager has something to render', () => {
    expect(paged([], 0, { page: 1, perPage: 25, offset: 0 }).pageCount).toBe(1);
  });

  it('does not add a page for an exactly full last one', () => {
    expect(paged([], 50, { page: 1, perPage: 25, offset: 0 }).pageCount).toBe(2);
    expect(paged([], 51, { page: 1, perPage: 25, offset: 0 }).pageCount).toBe(3);
  });
});
