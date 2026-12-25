<script lang="ts">
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

  /**
   * The GOV.UK error summary, one pattern for every form: shown once a submit
   * finds two or more problems (one is said beside its field, which takes
   * focus), titled "Two things to fix", each line a link that moves focus to its
   * field. The form focuses it after the failed submit (`ref`), so it is not
   * also a live region: a screen reader reads it once, as focus lands.
   */
  let {
    errors,
    id,
    ref = $bindable(null),
    class: className,
  }: {
    /** `[control id, message]` in the order the fields appear. */
    errors: readonly (readonly [string, string])[];
    id?: string;
    ref?: HTMLElement | null;
    class?: string;
  } = $props();

  const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  let title = $derived(`${WORDS[errors.length] ?? errors.length} things to fix`);

  function focusField(event: MouseEvent, fieldId: string) {
    event.preventDefault();
    document.getElementById(fieldId)?.focus();
  }
</script>

{#if errors.length > 1}
  <Alert.Root variant="destructive" role="none" tabindex={-1} {id} bind:ref class={className}>
    <CircleAlertIcon />
    <Alert.Title class="font-bold">{title}</Alert.Title>
    <Alert.Description>
      <ul class="mt-1 flex flex-col gap-1">
        {#each errors as [fieldId, message] (fieldId)}
          <li>
            <a
              href="#{fieldId}"
              onclick={(event) => focusField(event, fieldId)}
              class="underline underline-offset-4"
            >
              {message}
            </a>
          </li>
        {/each}
      </ul>
    </Alert.Description>
  </Alert.Root>
{/if}
