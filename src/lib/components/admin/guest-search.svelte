<script lang="ts">
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';

  /**
   * Find a guest by name, email or phone: what an admin is told on a call.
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
    label = 'Search guests',
    on = 'card'
  }: {
    query: string;
    keep?: Record<string, string>;
    clearHref: string;
    label?: string;
    /**
     * Which surface it sits on. A field is a block in the other surface's
     * colour, so on a card it is the ground and on the ground it is a card:
     * either way it has an edge to read.
     */
    on?: 'card' | 'ground';
  } = $props();

  let surface = $derived(
    on === 'ground' ? 'border-card bg-card shadow-hard' : 'border-background bg-background'
  );
</script>

<form method="get" role="search" class="w-full sm:max-w-sm">
  {#each Object.entries(keep) as [name, value] (name)}
    <input type="hidden" {name} {value} />
  {/each}
  <div
    class="flex min-h-12 items-center gap-2.5 rounded-xl border-2 px-3.5 focus-within:border-ring {surface}"
  >
    <SearchIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <input
      name="q"
      type="search"
      value={query}
      placeholder="Name, email or phone"
      aria-label={label}
      class="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
    />
    {#if query}
      <a
        href={clearHref}
        class="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        aria-label="Clear the search"
      >
        <XIcon class="size-4" />
      </a>
    {/if}
  </div>
</form>
