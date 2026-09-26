<script lang="ts" generics="T extends string">
  import * as ToggleGroup from '$lib/components/ui/toggle-group';

  /**
   * The segmented pill: a card with one charcoal item, never the lamp. One of
   * the options is always chosen.
   */
  let {
    options,
    value = $bindable(),
    label
  }: {
    options: readonly { key: T; label: string }[];
    value: T;
    /** The group's accessible name. */
    label: string;
  } = $props();
</script>

<!-- bits-ui clears a single-select group when the active item is clicked
     again, so the setter drops the empty value and the choice stays. -->
<ToggleGroup.Root
  type="single"
  variant="outline"
  bind:value={
    () => value,
    (next) => {
      if (next) value = next as T;
    }
  }
  class="gap-1 rounded-xl bg-card p-1 shadow-hard *:h-10 *:rounded-[0.75rem] *:border-0 *:bg-transparent *:px-4 *:font-bold *:data-[state=on]:bg-foreground *:data-[state=on]:text-background"
  aria-label={label}
>
  {#each options as option (option.key)}
    <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
  {/each}
</ToggleGroup.Root>
