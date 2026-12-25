<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as InputGroup from '#lib/components/ui/input-group/index.js';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';

  /**
   * The one toolbar above a console list: filters on the left, then the guest search and the
   * export. The search is a GET form, not a client filter: the list is paged on the server.
   * `keep` carries the page's other parameters; the page number deliberately does not survive.
   */
  let {
    filters,
    search,
    exportHref,
  }: {
    filters?: Snippet;
    search?: { query: string; keep?: Record<string, string>; clearHref: string };
    /** Left out when there is nothing to export, or for the demo. */
    exportHref?: string | null;
  } = $props();
</script>

{#if filters || search || exportHref}
  <div class="mb-4 flex flex-wrap items-center gap-3">
    {#if filters}
      <div class="max-w-full min-w-0 shrink-0">{@render filters()}</div>
    {/if}
    <div
      class={[
        'flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap',
        filters && 'sm:ml-auto',
      ]}
    >
      {#if search}
        <form method="get" role="search" class="w-full sm:w-80">
          {#each Object.entries(search.keep ?? {}) as [name, value] (name)}
            <input type="hidden" {name} {value} />
          {/each}
          <InputGroup.Root class="min-h-11 rounded-xl border-2 border-input bg-card dark:bg-card">
            <InputGroup.Addon><SearchIcon /></InputGroup.Addon>
            <InputGroup.Input
              name="q"
              type="search"
              value={search.query}
              placeholder="Name, email or phone"
              aria-label="Search guests"
            />
            {#if search.query}
              <InputGroup.Addon align="inline-end">
                <a
                  href={search.clearHref}
                  class="flex size-6 items-center justify-center rounded-full hover:text-foreground"
                  aria-label="Clear the search"
                >
                  <XIcon />
                </a>
              </InputGroup.Addon>
            {/if}
          </InputGroup.Root>
        </form>
      {/if}
      {#if exportHref}
        <Button href={exportHref} variant="cta-outline" size="cta-sm" download>
          <DownloadIcon data-icon="inline-start" />
          Export CSV
        </Button>
      {/if}
    </div>
  </div>
{/if}
