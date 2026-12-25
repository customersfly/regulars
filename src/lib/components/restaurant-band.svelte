<script lang="ts" module>
  import { Badge } from '#lib/components/ui/badge/index.js';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';

  export type BandStatus = 'live' | 'paused' | 'demo';

  /** A pause is true of every tab and outranks the demo, which outranks "live". */
  export function bandStatus(r: { paused: boolean; demo: boolean }): BandStatus {
    return r.paused ? 'paused' : r.demo ? 'demo' : 'live';
  }

  /**
   * The band's status chip, for anywhere else a restaurant's state is shown, so every place
   * says the same three words. `surface` is what it sits on: the page's ground, or a card.
   */
  export { statusBadge };
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import RestaurantMark from '#lib/components/restaurant-mark.svelte';
  import TabRail, { type RailTab } from '#lib/components/tab-rail.svelte';
  import { cn } from '#lib/utils.js';

  /**
   * One restaurant's band: its mark, its name (the page's `h1`), its status and the rail of
   * its sections. Plain props, so the owner dashboard and the console say the same words.
   * `actions` sits at the end of the name row; `aside` at the end of the rail row from `sm:`.
   */
  let {
    name,
    logoKey,
    status,
    tabs,
    railLabel,
    slugLine,
    heading,
    actions,
    aside,
    class: className,
  }: {
    name: string;
    logoKey: string | null;
    status: BandStatus;
    tabs: readonly RailTab[];
    /** The rail's accessible name, e.g. "Restaurant sections". */
    railLabel: string;
    /** Said in mono beside the name ("/bella-vista-kitchen"). */
    slugLine?: string;
    /** Drawn inside the `h1` in place of the name: the dashboard's restaurant switcher. */
    heading?: Snippet;
    actions?: Snippet;
    aside?: Snippet;
    class?: string;
  } = $props();
</script>

{#snippet statusBadge(
  status: BandStatus,
  surface: 'ground' | 'card' = 'ground',
  size: 'sm' | 'md' = 'md',
)}
  {#if status === 'paused'}
    <Badge variant="alert" {size}><CirclePauseIcon />Messages paused</Badge>
  {:else if status === 'demo'}
    <!-- No dot: the dot says "live", and a demo's figures are generated. -->
    <Badge variant={surface === 'card' ? 'muted' : 'ground'} {size}>Demo</Badge>
  {:else}
    <Badge variant="ink" lit {size}>Live</Badge>
  {/if}
{/snippet}

<div class={cn('flex flex-col gap-4', className)}>
  <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
    <div class="flex min-w-0 items-center gap-3.5 sm:gap-4">
      <RestaurantMark {name} {logoKey} size="band" />
      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <!-- Wraps rather than truncates: the name is the only thing naming the page. -->
        <h1 class="min-w-0 font-display text-3xl text-balance break-words sm:text-4xl">
          {#if heading}{@render heading()}{:else}{name}{/if}
        </h1>
        {#if slugLine}
          <p class="font-mono text-caption break-all text-muted-foreground">{slugLine}</p>
        {/if}
        {@render statusBadge(status)}
      </div>
    </div>
    {#if actions}
      <div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
    {/if}
  </div>

  <div class="flex items-center justify-between gap-4">
    <TabRail
      label={railLabel}
      {tabs}
      class={cn('min-w-0 sm:-mx-6 sm:px-6', aside && 'sm:me-0 sm:pe-0')}
    />
    {#if aside}
      <div class="hidden shrink-0 sm:block">{@render aside()}</div>
    {/if}
  </div>
</div>
