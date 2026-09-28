<script lang="ts">
  import type { Snippet } from 'svelte';

  // The opening line of an admin page; inside a restaurant, the band above names
  // it. `description` is a snippet because it usually carries a count. `level`
  // is 1 on the console's own pages, where this names the page, and 2 under a
  // restaurant, where the band's name is the `h1`.
  let {
    title,
    level = 2,
    description,
    actions
  }: { title: string; level?: 1 | 2; description?: Snippet; actions?: Snippet } = $props();
</script>

<div class="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div class="min-w-0">
    <svelte:element this={`h${level}`} class="font-display text-3xl text-balance">
      {title}
    </svelte:element>
    {#if description}
      <p class="mt-2 max-w-prose text-small leading-relaxed text-pretty text-muted-foreground">
        {@render description()}
      </p>
    {/if}
  </div>
  {#if actions}
    <div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
  {/if}
</div>
