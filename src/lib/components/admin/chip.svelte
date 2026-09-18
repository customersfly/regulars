<script lang="ts" module>
  // The console's one status pill. A chip is a block in the other surface's
  // colour, so `plain` (on a card) is the ground and `ground` is a card: in the
  // dark, where `shadow-hard` draws nothing, that fill is the only edge it has.
  // `ink` is the charcoal state chip ("Live", "Sending"), `alert` is the red
  // one. None is ever the lamp: a screen's single lit thing is a control or a tile.
  export type ChipTone = 'plain' | 'ground' | 'ink' | 'alert';
  export type ChipSize = 'sm' | 'md';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '$lib/utils';

  let {
    tone = 'plain',
    size = 'md',
    class: className,
    children,
    ...rest
  }: {
    tone?: ChipTone;
    size?: ChipSize;
    class?: string;
    children: Snippet;
    [key: string]: unknown;
  } = $props();

  const TONES: Record<ChipTone, string> = {
    plain: 'bg-background text-foreground',
    ground: 'bg-card text-foreground shadow-hard',
    ink: 'bg-foreground text-background',
    alert: 'bg-destructive/15 text-destructive'
  };

  const SIZES: Record<ChipSize, string> = {
    sm: 'gap-1.5 px-2.5 py-1 text-xs font-semibold',
    md: 'gap-1.5 px-3 py-1.5 text-[13px] font-bold'
  };
</script>

<span
  class={cn(
    'inline-flex items-center rounded-full whitespace-nowrap',
    TONES[tone],
    SIZES[size],
    className
  )}
  {...rest}
>
  {@render children()}
</span>
