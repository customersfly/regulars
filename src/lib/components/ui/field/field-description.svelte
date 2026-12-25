<script lang="ts">
  import { cn, type WithElementRef } from '#lib/utils.js';
  import type { HTMLAttributes } from 'svelte/elements';
  import { getFieldContext } from './field-context.svelte.js';

  let {
    ref = $bindable(null),
    class: className,
    children,
    id,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLParagraphElement>> = $props();

  const uid = $props.id();
  const field = getFieldContext();
  let ownId = $derived(id ?? `${uid}-description`);
  // The field's control announces this hint with itself.
  $effect(() => field?.describe(ownId));
</script>

<p
  bind:this={ref}
  id={ownId}
  data-slot="field-description"
  class={cn(
    'text-left text-sm leading-normal font-normal text-muted-foreground group-has-[[data-orientation=horizontal]]/field:text-balance [[data-variant=legend]+&]:-mt-1.5',
    'last:mt-0 nth-last-2:-mt-1',
    '[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary-ink',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</p>
