<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import GuestSearch from './guest-search.svelte';

  /**
   * The one toolbar above an admin index (Customers, Offers, Demo leads), on the
   * ground rather than in a card: filters on the left, then the search and the
   * export on the right. Each part is optional; a page shows what it has.
   */
  let {
    filters,
    search,
    exportHref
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
    <!-- To the right of filters; with none, it starts where the table does. -->
    <div
      class={[
        'flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap',
        filters && 'sm:ml-auto'
      ]}
    >
      {#if search}
        <GuestSearch {...search} />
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
