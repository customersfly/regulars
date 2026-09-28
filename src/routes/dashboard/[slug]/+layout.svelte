<script lang="ts">
  import { page } from '$app/state';
  import { RANGES } from '$lib/dashboard/series';
  import RestaurantBand, { bandStatus } from '$lib/components/restaurant-band.svelte';
  import Segmented from '$lib/components/dashboard/segmented.svelte';
  import { ResultsRange, setResultsRange } from '$lib/components/dashboard/range-context.svelte';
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

  // The results range lives here so its control can sit on the rail row. It shows
  // from the first signup: before that there is nothing to range over.
  const range = setResultsRange(new ResultsRange());
  let ranged = $derived(
    page.route.id === '/dashboard/[slug]' && (page.data.stats?.signups ?? 0) > 0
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
