<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * The opening line of one of a restaurant's pages.
   *
   * It replaced `back-link.svelte`, which each of these pages used to lead
   * with: a grey arrow and the restaurant's name, doing the work of both
   * navigation and identity and doing neither visibly. Both moved up into the
   * band (`/admin/restaurants/[id]/+layout.svelte`) — the band names the
   * restaurant, the rail navigates it — so a page below is free to lead with
   * its own subject, which is what this is.
   *
   * `description` is a snippet rather than a string because every one of these
   * pages counts something in it, and a count that has to read well at zero,
   * one and four hundred is a sentence with markup in it.
   */
  let {
    title,
    description,
    actions
  }: { title: string; description?: Snippet; actions?: Snippet } = $props();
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
