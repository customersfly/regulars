<script lang="ts" module>
  export type ChipTone = 'live' | 'alert' | 'quiet' | 'off';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * The section's one status pill. `live` is charcoal carrying the amber disc,
   * the way the owner band marks a running restaurant; `alert` is a stop or a
   * pause; `quiet` and `off` are the rest, `off` in the caption grey.
   */
  let {
    tone,
    class: className,
    children
  }: { tone: ChipTone; class?: string; children: Snippet } = $props();

  const TONES: Record<ChipTone, string> = {
    live: 'bg-foreground text-background',
    alert: 'bg-destructive/10 text-destructive',
    quiet: 'bg-background text-foreground',
    off: 'bg-background text-muted-foreground'
  };
</script>

<span
  class={[
    'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-bold',
    TONES[tone],
    className
  ]}
>
  {#if tone === 'live'}
    <span class="size-[7px] rounded-full bg-primary"></span>
  {/if}
  {@render children()}
</span>
