<script lang="ts">
  import { goto } from '$app/navigation';
  import { page as currentPage } from '$app/state';
  import * as Pagination from '$lib/components/ui/pagination';
  import { cn } from '$lib/utils';

  // Page state lives in the URL, so a `use:enhance` action on the same page
  // re-runs `load` for the page the admin is on rather than dropping to page one.
  let {
    total,
    page,
    perPage
  }: {
    total: number;
    page: number;
    perPage: number;
  } = $props();

  function open(next: number) {
    const url = new URL(currentPage.url);
    // Page one is the bare URL, so one view has one URL.
    if (next <= 1) url.searchParams.delete('page');
    else url.searchParams.set('page', String(next));
    goto(url, { replaceState: false });
  }

  // One square per page, the current one charcoal. Sized for a thumb rather
  // than for a mouse, since the console is read on a phone as often as a desk.
  const SQUARE =
    'flex h-10 min-w-10 items-center justify-center rounded-xl px-2.5 text-sm font-semibold';
</script>

{#if total > perPage}
  <Pagination.Root count={total} {perPage} {page} onPageChange={open}>
    {#snippet children({ pages, currentPage: active })}
      <Pagination.Content class="gap-1.5">
        <Pagination.Item>
          <Pagination.PrevButton class="{SQUARE} hover:bg-accent" />
        </Pagination.Item>
        {#each pages as p (p.key)}
          {#if p.type === 'ellipsis'}
            <Pagination.Item>
              <Pagination.Ellipsis class={SQUARE} />
            </Pagination.Item>
          {:else}
            <Pagination.Item>
              <Pagination.Link
                page={p}
                isActive={active === p.value}
                class={cn(
                  SQUARE,
                  active === p.value
                    ? 'bg-foreground text-background hover:bg-foreground'
                    : 'hover:bg-accent'
                )}
              >
                {p.value}
              </Pagination.Link>
            </Pagination.Item>
          {/if}
        {/each}
        <Pagination.Item>
          <Pagination.NextButton class="{SQUARE} hover:bg-accent" />
        </Pagination.Item>
      </Pagination.Content>
    {/snippet}
  </Pagination.Root>
{/if}
