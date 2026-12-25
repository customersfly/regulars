<script lang="ts">
  import { describedBy, getFieldContext } from '#lib/components/ui/field/field-context.svelte.js';
  import { cn, type WithElementRef, type WithoutChildren } from '#lib/utils.js';
  import type { HTMLTextareaAttributes } from 'svelte/elements';

  let {
    ref = $bindable(null),
    value = $bindable(),
    class: className,
    'data-slot': dataSlot = 'textarea',
    ...restProps
  }: WithoutChildren<WithElementRef<HTMLTextareaAttributes>> = $props();

  // A hint or error in the same `Field` describes the control.
  const field = getFieldContext();
</script>

<textarea
  bind:this={ref}
  data-slot={dataSlot}
  class={cn(
    'flex field-sizing-content min-h-24 w-full rounded-xl border-2 border-input bg-background px-3.5 py-3 text-base transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-small',
    className,
  )}
  bind:value
  {...restProps}
  aria-describedby={describedBy(restProps['aria-describedby'], field)}
></textarea>
