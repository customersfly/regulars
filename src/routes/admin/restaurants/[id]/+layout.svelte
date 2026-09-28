<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import { page } from '$app/state';
  import RestaurantBand, { bandStatus } from '$lib/components/restaurant-band.svelte';
  import { Button } from '$lib/components/ui/button';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import type { LayoutData } from './$types';

  // One restaurant's band inside the admin console: the owner dashboard's own
  // band (same mark, name, status words and switcher), with the doors out
  // (Owner view, Guest signup) on the name row and the rail of its five pages.
  // Child pages carry no back link and never repeat the name.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}`);

  // The overview is the bare path, so it is current only when nothing follows it.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  let tabs = $derived(
    [
      { href: base, label: 'Overview' },
      { href: `${base}/customers`, label: 'Customers' },
      { href: `${base}/offers`, label: 'Offers' },
      { href: `${base}/sends`, label: 'Failed sends', count: data.failedSends },
      { href: `${base}/qr`, label: 'QR & print' }
    ].map((tab) => ({ ...tab, current: isCurrent(tab.href) }))
  );
</script>

<!-- The way back is the console's breadcrumb above this band (`admin/+layout.svelte`). -->
<RestaurantBand
  class="mb-6"
  restaurant={data.restaurant}
  status={bandStatus({ paused: data.restaurant.pausedAt !== null, demo: data.restaurant.isDemo })}
  {tabs}
  railLabel="{data.restaurant.name} sections"
  restaurants={data.restaurants}
  baseOf={(rest) => `/admin/restaurants/${rest.id}`}
>
  {#snippet actions()}
    <!-- Both leave /admin, so they open in a new tab. -->
    <Button
      href="/dashboard/{data.restaurant.slug}"
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Owner view<span class="sr-only"> (opens in a new tab)</span>
      <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
    </Button>
    <Button
      href={signupPath(data.restaurant.slug)}
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Guest signup<span class="sr-only"> (opens in a new tab)</span>
      <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
    </Button>
  {/snippet}
</RestaurantBand>

{@render children()}
