<script lang="ts" generics="T extends string">
  import type { Component } from 'svelte';
  import { RadioGroup } from 'bits-ui';
  import { toggleVariants } from '#lib/components/ui/toggle/index.js';
  import { cn } from '#lib/utils.js';

  /**
   * The segmented control: a track with one charcoal item, never the lamp. One
   * option is always chosen. bits-ui's radio group gives it `role="radio"`,
   * `aria-checked`, arrow keys, and a tab stop on the chosen option. `surface` names what the track
   * sits on: the page's ground (a card track) or a card (a muted one); `class`
   * places it.
   */
  let {
    options,
    value = $bindable(),
    label,
    surface = 'ground',
    fill = false,
    compact = false,
    class: className
  }: {
    /** With an `icon`, the icon leads its label. */
    options: readonly { key: T; label: string; icon?: Component<{ class?: string }> }[];
    value: T;
    /** The group's accessible name. */
    label: string;
    surface?: 'ground' | 'card';
    /** Items share the track's full width. */
    fill?: boolean;
    /** Under 360px the labels are said, not shown: icons alone (the phone menu's theme). */
    compact?: boolean;
    class?: string;
  } = $props();
</script>

<!-- A radio group, not a toggle group: Tab lands on the chosen option (a roving
     tab stop), which a screen reader then reads as checked. One option is always chosen. -->
<RadioGroup.Root
  orientation="horizontal"
  bind:value={() => value, (next) => (value = next as T)}
  class={cn(
    'inline-flex gap-1 rounded-3xl p-1',
    surface === 'ground' ? 'bg-card shadow-hard' : 'bg-muted',
    fill && 'w-full *:flex-1',
    className
  )}
  aria-label={label}
>
  {#each options as option (option.key)}
    <RadioGroup.Item
      value={option.key}
      class={cn(
        toggleVariants({ variant: 'segment', size: 'segment' }),
        'rounded-[calc(var(--radius-3xl)-0.25rem)] font-bold data-[state=checked]:bg-foreground data-[state=checked]:text-background data-[state=checked]:hover:bg-foreground'
      )}
    >
      {#if option.icon}<option.icon class="size-4" />{/if}
      <span class={[compact && option.icon && 'max-[22.5rem]:sr-only']}>{option.label}</span>
    </RadioGroup.Item>
  {/each}
</RadioGroup.Root>
