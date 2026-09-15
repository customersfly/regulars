<script lang="ts">
  import type { Snippet } from 'svelte';

  // The opening line of one of a restaurant's admin pages; the band above names
  // the restaurant. `description` is a snippet because it usually carries a count.
  let { title, description, actions }: { title: string; description?: Snippet; actions?: Snippet } =
    $props();
</script>

<div class="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
  <div class="min-w-0">
    <h2 class="font-display text-2xl font-semibold tracking-tight">{title}</h2>
    {#if description}
      <p class="mt-1 max-w-prose text-sm text-muted-foreground">{@render description()}</p>
    {/if}
  </div>
  {#if actions}
    <div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
  {/if}
</div>
