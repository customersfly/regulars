<script lang="ts" module>
  import { page as current } from '$app/state';

  /** The page a list's URL asks for: 1 for anything odd, capped to an offset SQL can take. */
  export function pageOf(url: typeof current.url): number {
    return Math.min(Math.max(1, Math.trunc(Number(url.searchParams.get('page'))) || 1), 1e6);
  }
</script>

<script lang="ts">
  import * as Pagination from '#lib/components/ui/pagination/index.js';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import { formatCount } from '#lib/format.js';
  import { cn } from '#lib/utils.js';

  // Page state lives in the URL, so each step is a plain link that keeps the search and filter.
  let { total, page, perPage }: { total: number; page: number; perPage: number } = $props();

  let pages = $derived(Math.max(1, Math.ceil(total / perPage)));
  // Which rows this page holds, as the footer says it: "26–50 of 440".
  let first = $derived((page - 1) * perPage + 1);
  let last = $derived(Math.min(page * perPage, total));

  // The first and last page and one either side of this one. A gap of one page shows that
  // page; a longer gap is an ellipsis.
  let shown = $derived.by(() => {
    const wanted = [...new Set([1, page - 1, page, page + 1, pages])]
      .filter((n) => n >= 1 && n <= pages)
      .sort((a, b) => a - b);
    const out: (number | 'gap')[] = [];
    for (const n of wanted) {
      const previous = out.at(-1);
      if (typeof previous === 'number' && n - previous === 2) out.push(n - 1);
      else if (typeof previous === 'number' && n - previous > 2) out.push('gap');
      out.push(n);
    }
    return out;
  });

  function hrefFor(n: number): string {
    const params = new URLSearchParams(current.url.search);
    // Page one is the bare URL, so one view has one URL.
    if (n <= 1) params.delete('page');
    else params.set('page', String(n));
    const search = params.size ? `?${params}` : '';
    return `${current.url.pathname}${search}`;
  }

  // Sized for a thumb: the console is read on a phone as often as at a desk.
  const SQUARE =
    'flex h-10 min-w-10 items-center justify-center gap-1 rounded-xl px-2.5 text-sm font-semibold';
</script>

{#if total > 0 && page <= pages}
  <div class="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
    <p class="text-sm text-muted-foreground tabular-nums">
      {formatCount(first)}–{formatCount(last)} of {formatCount(total)}
    </p>
    {#if pages > 1}
      <nav aria-label="Pages">
        <Pagination.Content class="flex-wrap gap-1.5">
          {#if page > 1}
            <Pagination.Item>
              <a href={hrefFor(page - 1)} rel="prev" class="{SQUARE} hover:bg-accent">
                <ChevronLeftIcon class="size-4" aria-hidden="true" />
                <span>Previous</span>
              </a>
            </Pagination.Item>
          {/if}
          {#each shown as n, i (n === 'gap' ? `gap-${i}` : n)}
            <Pagination.Item>
              {#if n === 'gap'}
                <Pagination.Ellipsis class={SQUARE} />
              {:else}
                <a
                  href={hrefFor(n)}
                  aria-current={n === page ? 'page' : undefined}
                  aria-label="Page {n}"
                  class={cn(
                    SQUARE,
                    'tabular-nums',
                    n === page ? 'bg-foreground text-background' : 'hover:bg-accent',
                  )}
                >
                  {n}
                </a>
              {/if}
            </Pagination.Item>
          {/each}
          {#if page < pages}
            <Pagination.Item>
              <a href={hrefFor(page + 1)} rel="next" class="{SQUARE} hover:bg-accent">
                <span>Next</span>
                <ChevronRightIcon class="size-4" aria-hidden="true" />
              </a>
            </Pagination.Item>
          {/if}
        </Pagination.Content>
      </nav>
    {/if}
  </div>
{/if}
