<script lang="ts">
  import { page as current } from '$app/state';
  import { Button } from '$lib/components/ui/button';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';

  // Page state lives in the URL, so each step is a plain link that keeps the
  // search and filter, and an action on the page re-runs the same page's load.
  let { total, page, perPage }: { total: number; page: number; perPage: number } = $props();

  let pages = $derived(Math.max(1, Math.ceil(total / perPage)));

  function hrefFor(n: number): string {
    const url = new URL(current.url);
    // Page one is the bare URL, so one view has one URL.
    if (n <= 1) url.searchParams.delete('page');
    else url.searchParams.set('page', String(n));
    return `${url.pathname}${url.search}`;
  }
</script>

{#if pages > 1 && page <= pages}
  <nav aria-label="Pages" class="flex items-center justify-between gap-3">
    {#if page > 1}
      <Button href={hrefFor(page - 1)} variant="cta-outline" size="cta-sm" rel="prev">
        <ChevronLeftIcon data-icon="inline-start" />
        Previous
      </Button>
    {:else}
      <span></span>
    {/if}
    <p class="text-sm text-muted-foreground tabular-nums">Page {page} of {pages}</p>
    {#if page < pages}
      <Button href={hrefFor(page + 1)} variant="cta-outline" size="cta-sm" rel="next">
        Next
        <ChevronRightIcon data-icon="inline-end" />
      </Button>
    {:else}
      <span></span>
    {/if}
  </nav>
{/if}
