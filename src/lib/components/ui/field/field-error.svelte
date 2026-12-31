<script lang="ts" module>
  // The form a person just submitted and where focus was, until they type again: the errors it
  // brings back take focus once. Tracked here so every form gets it without wiring, and never
  // on page load or while typing, when moving focus would only get in the way.
  let submitted: { form: EventTarget | null; focused: Element | null } | null = null;
  if (typeof document !== 'undefined') {
    document.addEventListener(
      'submit',
      (event) => (submitted = { form: event.target, focused: document.activeElement }),
      true,
    );
    document.addEventListener('input', () => (submitted = null), true);
  }

  const CONTROL =
    '[aria-invalid="true"], button[data-invalid], input:not([type="hidden"]), textarea, select, [role="combobox"], [role="radio"]';

  /**
   * After a refused submit, the first error's control takes focus, so a screen reader reads
   * the field and its error (the control is described by it). One per submit, for the form.
   */
  async function focusFirstError(form: HTMLFormElement) {
    if (submitted?.form !== form) return;
    const { focused } = submitted;
    submitted = null;
    // A task later: the field has registered this error on its control, and a form that moves
    // focus itself (to a summary, or a field it chose) has done so and keeps it.
    await new Promise((resolve) => setTimeout(resolve));
    const active = document.activeElement;
    if (active && active !== document.body && active !== focused) return;
    for (const error of form.querySelectorAll('[data-slot="field-error"]')) {
      const control = error.closest('[data-slot="field"]')?.querySelector<HTMLElement>(CONTROL);
      if (control) {
        control.scrollIntoView({ block: 'center' });
        control.focus({ preventScroll: true });
        return;
      }
    }
  }
</script>

<script lang="ts">
  import { cn, type WithElementRef } from '#lib/utils.js';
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
    errors?: Array<{ message?: string } | undefined>;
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

  $effect(() => {
    // Each refusal is a new array, so the same error twice still takes focus twice.
    void errors;
    const form = hasContent ? ref?.closest('form') : null;
    if (form) void focusFirstError(form);
  });

  const isMultipleErrors = $derived(errors && errors.length > 1);
  const singleErrorMessage = $derived(errors && errors.length === 1 && errors[0]?.message);
</script>

{#if hasContent}
  <!-- With no control of its own to take focus, the error is announced as it appears. -->
  <div
    bind:this={ref}
    id={ownId}
    data-slot="field-error"
    role={field ? undefined : 'alert'}
    class={cn(
      'grid grid-cols-[auto_1fr] items-start gap-x-1.5 text-sm font-normal text-destructive',
      className,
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
