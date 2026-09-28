<script lang="ts" generics="T extends string">
  import { RadioGroup } from 'bits-ui';
  import { toggleVariants } from '$lib/components/ui/toggle';
  import { cn } from '$lib/utils';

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
      {option.label}
    </RadioGroup.Item>
  {/each}
</RadioGroup.Root>
