<script lang="ts" module>
  const SIZES = {
    sm: 'size-11 rounded-[0.75rem] text-lg',
    md: 'size-12 rounded-[0.875rem] text-xl',
    lg: 'size-14 rounded-[1rem] text-2xl'
  } as const;

  export type MarkTileSize = keyof typeof SIZES;
</script>

<script lang="ts">
  import { guestAccent } from '$lib/guest-accent';
  import { monogramLetter } from '$lib/monogram';
  import { cn } from '$lib/utils';

  /**
   * A restaurant's mark in the console: the uploaded logo on a plate, or the
   * monogram filled with the restaurant's own ink. One square for both, so a
   * list of cards keeps a single column of tiles. The guest pages use
   * `BrandMark`, which prints the same logo on a ticket stub; this is the
   * console's flatter version of it and never appears in front of a guest.
   */
  let {
    name,
    logoKey,
    accent = null,
    size = 'md',
    class: className
  }: {
    name: string;
    logoKey: string | null;
    /** A `$lib/guest-accent` key; null is the house amber. */
    accent?: string | null;
    size?: MarkTileSize;
    class?: string;
  } = $props();

  let ink = $derived(guestAccent(accent));
</script>

{#if logoKey}
  <div
    class={cn(
      SIZES[size],
      'flex shrink-0 items-center justify-center overflow-hidden bg-background ring-1 ring-border',
      className
    )}
  >
    <img src="/logos/{logoKey}" alt="{name} logo" class="size-full object-contain p-1" />
  </div>
{:else}
  <!-- `aria-hidden`: the name it stands for is always beside it. -->
  <div
    class={cn(SIZES[size], 'flex shrink-0 items-center justify-center font-display', className)}
    style="background-color: {ink.fill}; color: {ink.onFill}"
    aria-hidden="true"
  >
    {monogramLetter(name)}
  </div>
{/if}
