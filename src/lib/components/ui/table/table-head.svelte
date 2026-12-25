<script lang="ts">
  import { cn, type WithElementRef } from '#lib/utils.js';
  import type { HTMLThAttributes } from 'svelte/elements';

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLThAttributes> = $props();
</script>

<th
  bind:this={ref}
  data-slot="table-head"
  class={cn(
    'px-4 py-3.5 text-left align-middle text-xs font-bold whitespace-nowrap text-muted-foreground [&:has([role=checkbox])]:pr-0',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</th>
