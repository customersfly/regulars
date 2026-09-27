<script lang="ts" generics="T extends string">
  import * as ToggleGroup from '$lib/components/ui/toggle-group';

  /** The segmented control: a card track with one charcoal item, never the lamp. One option is always chosen. */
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

<!-- bits-ui clears a single group when its chosen item is clicked again, and
     has no prop against it, so the setter drops the empty value. -->
<ToggleGroup.Root
  type="single"
  variant="segment"
  size="segment"
  spacing={1}
  bind:value={
    () => value,
    (next) => {
      if (next) value = next as T;
    }
  }
  class="rounded-3xl bg-card p-1 shadow-hard *:font-bold"
  aria-label={label}
>
  {#each options as option (option.key)}
    <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
  {/each}
</ToggleGroup.Root>
