<script lang="ts">
  import { page } from '$app/state';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import RestaurantSwitcher from '$lib/components/restaurant-switcher.svelte';
  import TabRail from '$lib/components/tab-rail.svelte';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // The one place the restaurant is named; each page below leads with its own work.
  let base = $derived(`/dashboard/${data.restaurant.slug}`);
  let tabs = $derived(
    [
      { href: base, label: 'Results' },
      { href: `${base}/campaigns`, label: 'Campaigns' },
      { href: `${base}/settings`, label: 'Settings' },
      ...(data.admin ? [{ href: `/admin/restaurants/${data.restaurant.id}`, label: 'Admin' }] : [])
    ].map((tab) => ({
      ...tab,
      current:
        tab.href === base ? page.url.pathname === base : page.url.pathname.startsWith(tab.href)
    }))
  );
</script>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pt-7 sm:px-6">
  <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
    <div class="flex min-w-0 items-center gap-3.5 sm:gap-4">
      <!-- The same mark the guest sees, so the two cannot disagree. -->
      <BrandMark name={data.restaurant.name} logoKey={data.restaurant.logoKey} size="band" />

      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h1 class="truncate font-display text-3xl sm:text-4xl" title={data.restaurant.name}>
          {data.restaurant.name}
        </h1>
        <!-- A pause is true of every tab, so it is announced on every tab. -->
        {#if data.restaurant.paused}
          <Badge variant="alert"><CirclePauseIcon />Messages paused</Badge>
        {:else if data.restaurant.demo}
          <!-- No dot: the dot says "live", and these figures are generated. -->
          <Badge variant="off" class="bg-muted">Demo · sample figures</Badge>
        {:else}
          <Badge variant="ink" lit>Live</Badge>
        {/if}
      </div>
    </div>

    {#if data.restaurants.length}
      <RestaurantSwitcher
        restaurants={data.restaurants}
        current={data.restaurant}
        baseOf={(rest) => `/dashboard/${rest.slug}`}
      >
        {#snippet trigger(props)}
          <Button
            {...props}
            variant="cta-outline"
            size="cta-sm"
            class="max-sm:ml-auto"
            aria-label="Switch restaurant, currently {data.restaurant.name}"
          >
            <ChevronDownIcon data-icon="inline-start" class="text-muted-foreground" />
            Switch restaurant
          </Button>
        {/snippet}
      </RestaurantSwitcher>
    {/if}
  </div>

  <TabRail label="Dashboard sections" {tabs} class="sm:-mx-6 sm:px-6" />
</div>

{@render children()}
