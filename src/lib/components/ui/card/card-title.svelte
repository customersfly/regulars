<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { cn, type WithElementRef } from '#lib/utils.js';

  let {
    ref = $bindable(null),
    class: className,
    level = 2,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLHeadingElement>> & {
    /** The heading level in the page's outline: 3 for a card inside an `h2` section. */
    level?: 2 | 3 | 4;
  } = $props();
</script>

<!-- A card's title is a heading, so the page outline lists its cards. The house tile
     title is set here; callers pass layout classes only. -->
<svelte:element
  this={`h${level}`}
  bind:this={ref}
  data-slot="card-title"
  class={cn(
    'text-lg leading-snug font-bold tracking-tight text-balance group-data-[size=sm]/card:text-small',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</svelte:element>
