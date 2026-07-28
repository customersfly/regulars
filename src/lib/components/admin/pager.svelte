<script lang="ts">
  import { goto } from '$app/navigation';
  import { page as currentPage } from '$app/state';
  import * as Pagination from '$lib/components/ui/pagination';

  /**
   * The pager for the admin lists.
   *
   * Page state lives in the URL rather than in the component, so a page is
   * linkable and — more usefully — an `use:enhance` form action on the same page
   * re-runs `load` for the URL the admin is already on, instead of dropping them
   * back to page one after every undo or retry.
   *
   * `keepFocus` and `noScroll` are off deliberately: paging is a navigation, and
   * the admin expects to land at the top of the new page.
   */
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
    // Page one is the bare URL — carrying `?page=1` around makes two URLs for
    // one view and reads as state that isn't there.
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
