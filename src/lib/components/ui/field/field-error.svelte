<script lang="ts">
  import { cn, type WithElementRef } from '$lib/utils.js';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Snippet } from 'svelte';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { getFieldContext } from './field-context.svelte.js';

  let {
    ref = $bindable(null),
    class: className,
    children,
    errors,
    id,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    children?: Snippet;
    errors?: { message?: string }[];
  } = $props();

  const hasContent = $derived.by(() => {
    // has slotted error
    if (children) return true;

    // no errors
    if (!errors || errors.length === 0) return false;

    // has an error but no message
    if (errors.length === 1 && !errors[0]?.message) {
      return false;
    }

    return true;
  });

  const uid = $props.id();
  const field = getFieldContext();
  let ownId = $derived(id ?? `${uid}-error`);
  // Registered only while shown, so a valid field is not described by nothing.
  $effect(() => {
    if (hasContent) return field?.describe(ownId);
  });

  const isMultipleErrors = $derived(errors && errors.length > 1);
  const singleErrorMessage = $derived(errors && errors.length === 1 && errors[0]?.message);
</script>

{#if hasContent}
  <div
    bind:this={ref}
    role="alert"
    id={ownId}
    data-slot="field-error"
    class={cn(
      'grid grid-cols-[auto_1fr] items-start gap-x-1.5 text-sm font-normal text-destructive',
      className
    )}
    {...restProps}
  >
    <!-- Colour is never the only sign: the icon marks it an error too. -->
    <CircleAlertIcon class="mt-0.5 size-4" aria-hidden="true" />
    <div>
      {#if children}
        {@render children()}
      {:else if singleErrorMessage}
        {singleErrorMessage}
      {:else if isMultipleErrors}
        <ul class="ml-4 flex list-disc flex-col gap-1">
          {#each errors ?? [] as error, index (index)}
            {#if error?.message}
              <li>{error.message}</li>
            {/if}
          {/each}
        </ul>
      {/if}
    </div>
  </div>
{/if}
