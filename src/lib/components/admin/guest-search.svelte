<script lang="ts">
  import * as InputGroup from '#lib/components/ui/input-group/index.js';
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';

  /**
   * Find a guest by name, email or phone. A GET form, not a client filter: the
   * list is paged on the server. `keep` carries the page's other parameters
   * (the Offers filter); the page number deliberately does not survive. It sits
   * on the ground in the index toolbar, so it is a card-coloured block.
   */
  let {
    query,
    keep = {},
    clearHref
  }: {
    query: string;
    keep?: Record<string, string>;
    clearHref: string;
  } = $props();
</script>

<form method="get" role="search" class="w-full sm:w-80">
  {#each Object.entries(keep) as [name, value] (name)}
    <input type="hidden" {name} {value} />
  {/each}
  <InputGroup.Root class="min-h-11 rounded-xl border-2 border-input bg-card dark:bg-card">
    <InputGroup.Addon>
      <SearchIcon />
    </InputGroup.Addon>
    <InputGroup.Input
      name="q"
      type="search"
      value={query}
      placeholder="Name, email or phone"
      aria-label="Search guests"
    />
    {#if query}
      <InputGroup.Addon align="inline-end">
        <a
          href={clearHref}
          class="flex size-6 items-center justify-center rounded-full hover:text-foreground"
          aria-label="Clear the search"
        >
          <XIcon />
        </a>
      </InputGroup.Addon>
    {/if}
  </InputGroup.Root>
</form>
