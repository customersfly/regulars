<script lang="ts" generics="T extends string">
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import { cn } from '$lib/utils';

  /**
   * The segmented control: a track with one charcoal item, never the lamp. One
   * option is always chosen. bits-ui gives a single group radio semantics
   * (`role="radio"`, `aria-checked`, arrow keys). `surface` names what the track
   * sits on: the page's ground (a card track) or a card (a muted one); `class`
   * places it.
   */
  let {
    options,
    value = $bindable(),
    label,
    surface = 'ground',
    fill = false,
    class: className
  }: {
    options: readonly { key: T; label: string }[];
    value: T;
    /** The group's accessible name. */
    label: string;
    surface?: 'ground' | 'card';
    /** Items share the track's full width. */
    fill?: boolean;
    class?: string;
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
  class={cn(
    'rounded-3xl p-1 *:font-bold',
    surface === 'ground' ? 'bg-card shadow-hard' : 'bg-muted',
    fill && 'w-full *:flex-1',
    className
  )}
  aria-label={label}
>
  {#each options as option (option.key)}
    <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
  {/each}
</ToggleGroup.Root>
