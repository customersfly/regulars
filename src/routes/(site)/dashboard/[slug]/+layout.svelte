<script lang="ts">
  import { page } from '$app/state';
  import { RANGES } from '#lib/dashboard/series.js';
  import { dashboardSections, routePattern } from '#lib/navigation.js';
  import RestaurantBand, { bandStatus } from '#lib/components/restaurant-band.svelte';
  import Segmented from '#lib/components/segmented.svelte';
  import { ResultsRange, setResultsRange } from '#lib/components/dashboard/range.svelte.js';
  import RestaurantSwitcher from '#lib/components/dashboard/restaurant-switcher.svelte';
  import type { LayoutProps } from './$types';

  // The one place the restaurant is named; each page below leads with its own work.
  let { data, children }: LayoutProps = $props();

  let r = $derived(data.restaurant);
  let tabs = $derived(dashboardSections(r, page.url.pathname, data.admin));

  // Held here so the control can sit on the rail row; Results reads it. Before the first
  // signup there is nothing to range over.
  const range = setResultsRange(new ResultsRange());
  let ranged = $derived(routePattern(page.route.id) === '/dashboard/[slug]' && data.ranged);
</script>

<div class="mx-auto w-full max-w-6xl px-4 pt-7 sm:px-6">
  <RestaurantBand
    name={r.name}
    logoKey={r.logoKey}
    status={bandStatus({ paused: r.paused, demo: r.isDemo })}
    {tabs}
    railLabel="Dashboard sections"
    slugLine={data.admin ? `/${r.slug}` : undefined}
    heading={data.restaurants.length > 1 ? switcher : undefined}
    aside={ranged ? rangeControl : undefined}
  />
</div>

{#snippet switcher()}
  <RestaurantSwitcher restaurants={data.restaurants} current={r} />
{/snippet}

{#snippet rangeControl()}
  <!-- Charcoal, never the lamp: the lamp on this screen is the signups tile. -->
  <Segmented options={RANGES} bind:value={range.key} label="Time range" />
{/snippet}

<div class="mx-auto w-full max-w-6xl px-4 pt-6 pb-14 sm:px-6 sm:pt-7 sm:pb-20">
  {@render children()}
</div>
