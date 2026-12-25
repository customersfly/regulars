<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * One topic of a handbook section. With `n` it is a numbered step of the onboarding
   * sequence and renders as a list item, so wrap steps in an `ol`.
   */
  let { id, title, n, children }: { id: string; title: string; n?: number; children: Snippet } =
    $props();
</script>

{#snippet heading()}
  <!-- Below `lg` the sticky section rail sits under the site header; a jump lands clear of both. -->
  <h3 {id} class="text-xl font-bold text-balance max-lg:scroll-mt-40 lg:scroll-mt-24">{title}</h3>
{/snippet}

{#if n === undefined}
  <div class="flex flex-col gap-3">
    {@render heading()}
    {@render children()}
  </div>
{:else}
  <li>
    <div class="flex items-center gap-4">
      <span
        class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-card font-display text-2xl tabular-nums shadow-hard"
        aria-hidden="true"
      >
        {n}
      </span>
      {@render heading()}
    </div>
    <div class="mt-3 ml-16 flex flex-col gap-3">{@render children()}</div>
  </li>
{/if}
