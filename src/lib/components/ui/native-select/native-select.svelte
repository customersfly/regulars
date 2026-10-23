<script lang="ts">
  import { describedBy, getFieldContext } from '#lib/components/ui/field/field-context.svelte.js';
  import { cn, type WithElementRef } from '#lib/utils.js';
  import type { HTMLSelectAttributes } from 'svelte/elements';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

  type NativeSelectProps = Omit<WithElementRef<HTMLSelectAttributes>, 'size'> & {
    /** `lg` sets 16px text, below which iOS zooms a focused field (guest forms). */
    size?: 'sm' | 'default' | 'lg';
  };

  let {
    ref = $bindable(null),
    value = $bindable(),
    class: className,
    size = 'default',
    children,
    ...restProps
  }: NativeSelectProps = $props();

  // A hint or error in the same `Field` describes the control.
  const field = getFieldContext();
</script>

<div
  class={cn(
    'cn-native-select-wrapper group/native-select relative w-fit has-[select:disabled]:opacity-50',
    className
  )}
  data-slot="native-select-wrapper"
  data-size={size}
>
  <select
    bind:value
    bind:this={ref}
    data-slot="native-select"
    data-size={size}
    class="min-h-12 w-full min-w-0 appearance-none rounded-xl border-2 border-input bg-background py-2 pr-10 pl-3.5 text-small transition-colors select-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:border-destructive data-[size=lg]:text-base data-[size=sm]:min-h-9 data-[size=sm]:rounded-lg data-[size=sm]:py-1 data-[size=sm]:text-sm"
    {...restProps}
    aria-describedby={describedBy(restProps['aria-describedby'], field)}
  >
    {@render children?.()}
  </select>
  <ChevronDownIcon
    class="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground select-none"
    aria-hidden
    data-slot="native-select-icon"
  />
</div>
