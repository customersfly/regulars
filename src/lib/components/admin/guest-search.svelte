<script lang="ts">
  import * as InputGroup from '$lib/components/ui/input-group';
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';

  /**
   * Find a guest by name, email or phone. A GET form, not a client filter: the
   * list is paged on the server. `keep` carries the page's other parameters
   * (the Offers filter); the page number deliberately does not survive.
   */
  let {
    query,
    keep = {},
    clearHref,
    on = 'card'
  }: {
    query: string;
    keep?: Record<string, string>;
    clearHref: string;
    /**
     * Which surface it sits on. A field is a block in the other surface's
     * colour, so on a card it is the ground and on the ground it is a card:
     * either way it has an edge to read.
     */
    on?: 'card' | 'ground';
  } = $props();
</script>

<form method="get" role="search" class="w-full sm:max-w-sm">
  {#each Object.entries(keep) as [name, value] (name)}
    <input type="hidden" {name} {value} />
  {/each}
  <InputGroup.Root
    class={[
      'min-h-12 rounded-xl border-2',
      on === 'ground'
        ? 'border-card bg-card shadow-hard dark:bg-card'
        : 'border-background bg-background dark:bg-background'
    ]}
  >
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
