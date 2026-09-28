<script lang="ts" module>
  import type { RailTab } from '$lib/components/tab-rail.svelte';

  export type BandStatus = 'live' | 'paused' | 'demo';

  export interface BandRestaurant {
    id: string;
    name: string;
    slug: string;
  }

  /** A pause is true of every tab and outranks the demo, which outranks "live". */
  export function bandStatus(r: { paused: boolean; demo: boolean }): BandStatus {
    return r.paused ? 'paused' : r.demo ? 'demo' : 'live';
  }

  export type { RailTab };
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Badge } from '$lib/components/ui/badge';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import RestaurantSwitcher from '$lib/components/restaurant-switcher.svelte';
  import TabRail from '$lib/components/tab-rail.svelte';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import { cn } from '$lib/utils';

  /**
   * One restaurant's band: its mark, its name (the page's `h1`), its status, and
   * the rail of its sections. With more than one restaurant to choose from, the
   * name is the switcher. Used by the owner dashboard and, later, the admin
   * console, so both say the same words: "Live", "Messages paused", "Demo".
   *
   * `actions` sits at the end of the name row (the admin console's doors out);
   * `aside` at the end of the rail row from `sm:` (the results range). Pages
   * below the band lead with their own work and never repeat the name.
   */
  let {
    restaurant,
    status,
    tabs,
    railLabel,
    restaurants = [],
    baseOf,
    actions,
    aside,
    class: className
  }: {
    restaurant: BandRestaurant & { logoKey: string | null };
    status: BandStatus;
    tabs: readonly RailTab[];
    /** The rail's accessible name, e.g. "Dashboard sections". */
    railLabel: string;
    /** Every restaurant the viewer can open; the name becomes the switcher from two. */
    restaurants?: readonly BandRestaurant[];
    /** A restaurant's own pages: where the switcher lands. Needed with `restaurants`. */
    baseOf?: (restaurant: BandRestaurant) => string;
    actions?: Snippet;
    aside?: Snippet;
    class?: string;
  } = $props();

  let switchable = $derived(restaurants.length > 1 && baseOf !== undefined);
</script>

<div class={cn('flex flex-col gap-4', className)}>
  <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
    <div class="flex min-w-0 items-center gap-3.5 sm:gap-4">
      <!-- The same mark the guest sees, so the two cannot disagree. -->
      <BrandMark name={restaurant.name} logoKey={restaurant.logoKey} size="band" />

      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <!-- Wraps rather than truncates: on a phone a two-line name beats an
             ellipsis, and the name is the only thing identifying the page. -->
        <h1 class="min-w-0 font-display text-3xl text-balance break-words sm:text-4xl">
          {#if switchable && baseOf}
            <RestaurantSwitcher {restaurants} current={restaurant} {baseOf}>
              {#snippet trigger(props)}
                <!-- The name is the switcher: one control, where the eye already is. -->
                <button
                  {...props}
                  type="button"
                  class="group/name rounded-xl text-left text-balance"
                >
                  {restaurant.name}<span class="sr-only">, switch restaurant</span>
                  <ChevronDownIcon
                    class="ms-0.5 inline-block size-6 align-[-0.12em] text-muted-foreground transition-[color,rotate] group-hover/name:text-foreground group-aria-expanded/name:rotate-180 motion-reduce:transition-none sm:size-7"
                    aria-hidden="true"
                  />
                </button>
              {/snippet}
            </RestaurantSwitcher>
          {:else}
            {restaurant.name}
          {/if}
        </h1>

        {#if status === 'paused'}
          <Badge variant="alert"><CirclePauseIcon />Messages paused</Badge>
        {:else if status === 'demo'}
          <!-- No dot: the dot says "live", and a demo's figures are generated. -->
          <Badge variant="ground">Demo</Badge>
        {:else}
          <Badge variant="ink" lit>Live</Badge>
        {/if}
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
