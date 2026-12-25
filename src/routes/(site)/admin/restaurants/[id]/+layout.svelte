<script lang="ts">
  import { page } from '$app/state';
  import { signupPath } from '#lib/guest-links.js';
  import { restaurantSections } from '#lib/navigation.js';
  import RestaurantBand, { bandStatus } from '#lib/components/restaurant-band.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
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
    <!-- Both leave the console, so they open in a new tab. -->
    <Button
      href="/dashboard/{r.slug}"
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Owner view<span class="sr-only">{' (opens in a new tab)'}</span>
      <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
    </Button>
    <Button
      href={signupPath(r.slug)}
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Guest signup<span class="sr-only">{' (opens in a new tab)'}</span>
      <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
    </Button>
  {/snippet}
</RestaurantBand>

{@render children()}
