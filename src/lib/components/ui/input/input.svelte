<script lang="ts">
  import { describedBy, getFieldContext } from '#lib/components/ui/field/field-context.svelte.js';
  import type { HTMLInputAttributes, HTMLInputTypeAttribute } from 'svelte/elements';
  import { cn, type WithElementRef } from '#lib/utils.js';

  type InputType = Exclude<HTMLInputTypeAttribute, 'file'>;

  type Props = WithElementRef<
    Omit<HTMLInputAttributes, 'type'> &
      ({ type: 'file'; files?: FileList | null } | { type?: InputType; files?: undefined })
  >;

  let {
    ref = $bindable(null),
    value = $bindable(),
    type,
    files = $bindable(),
    class: className,
    'data-slot': dataSlot = 'input',
    ...restProps
  }: Props = $props();

  // A hint or error in the same `Field` describes the control.
  const field = getFieldContext();
</script>

{#if type === 'file'}
  <input
    bind:this={ref}
    data-slot={dataSlot}
    class={cn(
      'min-h-12 w-full min-w-0 rounded-xl border-2 border-input bg-background px-3.5 py-2 text-base transition-colors file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-small',
      className,
    )}
    type="file"
    bind:files
    bind:value
    {...restProps}
    aria-describedby={describedBy(restProps['aria-describedby'], field)}
  />
{:else}
  <input
    bind:this={ref}
    data-slot={dataSlot}
    class={cn(
      'min-h-12 w-full min-w-0 rounded-xl border-2 border-input bg-background px-3.5 py-2 text-base transition-colors file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-small',
      className,
    )}
    {type}
    bind:value
    {...restProps}
    aria-describedby={describedBy(restProps['aria-describedby'], field)}
  />
{/if}
