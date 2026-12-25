<script lang="ts">
  import { page } from '$app/state';
  import { restaurantSections } from '#lib/navigation.js';
  import ViewLinks from '#lib/components/admin/view-links.svelte';
  import RestaurantBand, { bandStatus } from '#lib/components/restaurant-band.svelte';
  import type { LayoutProps } from './$types';

  // One restaurant's band in the console, with its doors out on the name row. Pages below
  // never repeat the name; the way back is the console's breadcrumb above.
  let { data, children }: LayoutProps = $props();

  let r = $derived(data.restaurant);
  let tabs = $derived(restaurantSections(r.id, page.url.pathname, data.failedSends));
</script>

<RestaurantBand
  class="mb-6"
  name={r.name}
  logoKey={r.logoKey}
  status={bandStatus({ paused: r.paused, demo: r.isDemo })}
  {tabs}
  railLabel="{r.name} sections"
  slugLine="/{r.slug}"
>
  {#snippet actions()}
    <ViewLinks slug={r.slug} />
  {/snippet}
</RestaurantBand>

{@render children()}
