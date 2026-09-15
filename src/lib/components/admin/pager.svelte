<script lang="ts">
  import { goto } from '$app/navigation';
  import { page as currentPage } from '$app/state';
  import * as Pagination from '$lib/components/ui/pagination';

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
</script>

{#if total > perPage}
  <Pagination.Root count={total} {perPage} {page} onPageChange={open}>
    {#snippet children({ pages, currentPage: active })}
      <Pagination.Content>
        <Pagination.Item>
          <Pagination.PrevButton />
        </Pagination.Item>
        {#each pages as p (p.key)}
          {#if p.type === 'ellipsis'}
            <Pagination.Item>
              <Pagination.Ellipsis />
            </Pagination.Item>
          {:else}
            <Pagination.Item>
              <Pagination.Link page={p} isActive={active === p.value}>
                {p.value}
              </Pagination.Link>
            </Pagination.Item>
          {/if}
        {/each}
        <Pagination.Item>
          <Pagination.NextButton />
        </Pagination.Item>
      </Pagination.Content>
    {/snippet}
  </Pagination.Root>
{/if}
