<script lang="ts">
  import { monogramLetter } from '#lib/monogram.js';

  /**
   * The restaurant's mark and name at the head of a guest page: its logo as uploaded, or the
   * monogram as a disc filled with its ink. The name is the page's `h1`, set large, only on a page
   * with no `heading` of its own; elsewhere it is small, since that heading follows close under.
   */
  let {
    name,
    logoKey,
    heading = false,
  }: {
    name: string;
    logoKey: string | null;
    /** The name is the page's heading. */
    heading?: boolean;
  } = $props();

  // A long name steps down rather than stacking five lines deep at 320px.
  let large = $derived(
    name.length <= 22 ? 'text-[2.25rem]' : name.length <= 40 ? 'text-[1.875rem]' : 'text-[1.5rem]',
  );
</script>

<header class={['flex flex-col items-center text-center', heading ? 'gap-5' : 'gap-2.5']}>
  {#if logoKey}
    <img
      src="/logos/{logoKey}"
      alt="{name} logo"
      class="block h-auto max-h-16 w-auto max-w-64 shrink-0 rounded-lg"
    />
  {:else}
    <div
      class="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary font-display text-3xl font-bold text-primary-foreground"
      aria-hidden="true"
    >
      {monogramLetter(name)}
    </div>
  {/if}
  <svelte:element
    this={heading ? 'h1' : 'p'}
    class={['font-display text-balance', heading ? large : 'text-lg -tracking-[0.02em]']}
  >
    {name}
  </svelte:element>
</header>
