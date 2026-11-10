<script lang="ts">
  import { page } from '$app/state';
  import { routePattern } from '#lib/route-pattern.js';
  import { RANGES } from '#lib/dashboard/series.js';
  import { dashboardSections } from '#lib/dashboard/sections.js';
  import RestaurantBand, { bandStatus } from '#lib/components/restaurant-band.svelte';
  import Segmented from '#lib/components/dashboard/segmented.svelte';
  import { ResultsRange, setResultsRange } from '#lib/components/dashboard/range-context.svelte.js';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // The one place the restaurant is named; each page below leads with its own work.
  let tabs = $derived(dashboardSections(data.restaurant, page.url.pathname, data.admin));

  // The results range lives here so its control can sit on the rail row. It shows
  // from the first signup: before that there is nothing to range over.
  const range = setResultsRange(new ResultsRange());
  let ranged = $derived(
    routePattern(page.route.id) === '/dashboard/[slug]' && (page.data.stats?.signups ?? 0) > 0
  );
</script>

<div class="mx-auto w-full max-w-6xl px-4 pt-7 sm:px-6">
  <RestaurantBand
    restaurant={data.restaurant}
    status={bandStatus(data.restaurant)}
    {tabs}
    railLabel="Dashboard sections"
    restaurants={data.restaurants}
    baseOf={(rest) => `/dashboard/${rest.slug}`}
    aside={ranged ? rangeControl : undefined}
  />
</div>

{#snippet rangeControl()}
  <!-- The lamp on this screen belongs to the signups tile, not the range. -->
  <Segmented options={RANGES} bind:value={range.key} label="Time range" />
{/snippet}

{@render children()}
