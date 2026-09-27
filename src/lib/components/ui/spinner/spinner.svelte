<script lang="ts">
  import { cn } from '$lib/utils.js';
  import Loader2Icon from '@lucide/svelte/icons/loader-2';
  import type { SVGAttributes } from 'svelte/elements';

  // `stroke` is deliberately not forwarded as a prop: lucide spreads the
  // caller's attributes last, so `stroke={undefined}` erased the `currentColor`
  // stroke and drew nothing. `color` is a lucide prop, where undefined means
  // its default.
  let {
    class: className,
    role = 'status',
    color,
    'aria-label': ariaLabel = 'Loading',
    ...restProps
  }: SVGAttributes<SVGSVGElement> = $props();
</script>

<Loader2Icon
  {role}
  color={color ?? undefined}
  aria-label={ariaLabel}
  class={cn('size-4 animate-spin', className)}
  {...restProps}
/>
