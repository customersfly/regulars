<script lang="ts">
  import { cn } from '$lib/utils';
  import { monogramLetter } from '$lib/monogram';

  // The restaurant's mark on a guest page: the uploaded logo, or the same
  // initial badge the restaurant's emails open with — `monogramLetter` is the
  // one answer to "which letter", so the owner is promised one fallback and
  // gets one (decisions.md §37).
  let {
    name,
    logoKey,
    class: className
  }: { name: string; logoKey: string | null; class?: string } = $props();
</script>

{#if logoKey}
  <img
    src="/logos/{logoKey}"
    alt="{name} logo"
    class={cn(
      'size-20 rounded-full bg-card object-cover ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className
    )}
  />
{:else}
  <div
    class={cn(
      'flex size-20 items-center justify-center rounded-full bg-primary/15 font-display text-3xl font-bold text-primary-ink ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className
    )}
    aria-hidden="true"
  >
    {monogramLetter(name)}
  </div>
{/if}
