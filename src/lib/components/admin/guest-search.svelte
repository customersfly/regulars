<script lang="ts">
  import * as InputGroup from '$lib/components/ui/input-group';
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';

  /**
   * Find a guest by name, email or phone — what an admin is told on a call.
   *
   * A plain GET form rather than a client filter: the list is paged on the
   * server, so a filter over the twenty-five rows on screen would miss the
   * guest on page nine. The result is a URL, so it survives a reload and can be
   * sent to someone. `keep` carries the page's other parameters (the Offers
   * filter) through the search; the page number deliberately does not survive,
   * since page four of the old list is not page four of the new one.
   */
  let {
    query,
    keep = {},
    clearHref,
    label = 'Search guests'
  }: {
    query: string;
    keep?: Record<string, string>;
    clearHref: string;
    label?: string;
  } = $props();
</script>

<form method="get" role="search" class="w-full sm:max-w-xs">
  {#each Object.entries(keep) as [name, value] (name)}
    <input type="hidden" {name} {value} />
  {/each}
  <InputGroup.Root class="h-9 bg-card">
    <InputGroup.Addon>
      <SearchIcon />
    </InputGroup.Addon>
    <InputGroup.Input
      name="q"
      type="search"
      value={query}
      placeholder="Name, email or phone"
      aria-label={label}
    />
    {#if query}
      <InputGroup.Addon align="inline-end">
        <a
          href={clearHref}
          class="flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          aria-label="Clear the search"
        >
          <XIcon class="size-4" />
        </a>
      </InputGroup.Addon>
    {/if}
  </InputGroup.Root>
</form>
