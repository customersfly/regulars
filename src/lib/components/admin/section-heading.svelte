<script lang="ts">
  import type { Snippet } from 'svelte';

  // The opening line of one of a restaurant's admin pages; the band above names
  // the restaurant. `description` is a snippet because it usually carries a count.
  let { title, description, actions }: { title: string; description?: Snippet; actions?: Snippet } =
    $props();
</script>

<div class="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div class="min-w-0">
    <h2 class="font-display text-3xl">{title}</h2>
    {#if description}
      <p class="mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
        {@render description()}
      </p>
    {/if}
  </div>
  {#if actions}
    <div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
  {/if}
</div>
