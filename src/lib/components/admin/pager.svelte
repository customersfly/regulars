<script lang="ts">
  import { page as current } from '$app/state';
  import * as Pagination from '#lib/components/ui/pagination/index.js';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import { formatCount } from '#lib/format.js';
  import { cn } from '#lib/utils.js';

  // Page state lives in the URL, so each step is a plain link that keeps the
  // search and filter, and an action on the page re-runs the same page's load.
  let { total, page, perPage }: { total: number; page: number; perPage: number } = $props();

  let pages = $derived(Math.max(1, Math.ceil(total / perPage)));
  // Which rows this page holds, as the footer says it: "26–50 of 440".
  let first = $derived((page - 1) * perPage + 1);
  let last = $derived(Math.min(page * perPage, total));

  // The first and last page and one either side of this one. A gap of one page
  // shows that page; a longer gap is an ellipsis.
  let shown = $derived.by(() => {
    const wanted = [...new Set([1, page - 1, page, page + 1, pages])]
      .filter((n) => n >= 1 && n <= pages)
      .sort((a, b) => a - b);
    const out: (number | 'gap')[] = [];
    for (const n of wanted) {
      const last = out.at(-1);
      if (typeof last === 'number' && n - last === 2) out.push(n - 1);
      else if (typeof last === 'number' && n - last > 2) out.push('gap');
      out.push(n);
    }
    return out;
  });

  function hrefFor(n: number): string {
    const url = new URL(current.url.href);
    // Page one is the bare URL, so one view has one URL.
    if (n <= 1) url.searchParams.delete('page');
    else url.searchParams.set('page', String(n));
    return `${url.pathname}${url.search}`;
  }

  // One square per page, the current one charcoal. Sized for a thumb rather
  // than for a mouse, since the console is read on a phone as often as a desk.
  const SQUARE =
    'flex h-10 min-w-10 items-center justify-center gap-1 rounded-xl px-2.5 text-sm font-semibold';
</script>

<!-- The count on the left, always; the squares on the right once there is a second page. -->
{#if total > 0 && page <= pages}
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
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
                    n === page ? 'bg-foreground text-background' : 'hover:bg-accent'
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
