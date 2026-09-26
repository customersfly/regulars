<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import { page } from '$app/state';
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import Chip from '$lib/components/admin/chip.svelte';
  import MarkTile from '$lib/components/admin/mark-tile.svelte';
  import TabRail, { type RailTab } from '$lib/components/admin/tab-rail.svelte';
  import RestaurantSwitcher from '$lib/components/restaurant-switcher.svelte';
  import { Button } from '$lib/components/ui/button';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import type { LayoutData } from './$types';

  // One restaurant's band inside the admin console: identity, the doors out
  // (Owner view, Guest signup, the switcher) and the rail of its five pages.
  // This band is the second level of navigation, so its child pages carry no
  // back link and never repeat the name.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}`);
  let paused = $derived(data.restaurant.pausedAt !== null);

  // The overview is the bare path, so it is current only when nothing follows it.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  let tabs: RailTab[] = $derived(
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
<div class="mb-6 flex flex-col gap-5">
  <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
    <div class="flex min-w-0 items-center gap-4">
      <MarkTile
        name={data.restaurant.name}
        logoKey={data.restaurant.logoKey}
        accent={data.restaurant.accent}
        size="lg"
      />
      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <!-- Wraps rather than truncates: on a phone a two-line name beats an
             ellipsis, and the name is the only thing identifying the page. -->
        <h1
          class="min-w-0 font-display text-3xl break-words sm:text-4xl"
          title={data.restaurant.name}
        >
          {data.restaurant.name}
        </h1>
        <p class="font-mono text-[13px] text-muted-foreground">/{data.restaurant.slug}</p>
        {#if data.restaurant.isDemo}
          <Chip tone="ground">Demo</Chip>
        {/if}
        {#if paused}
          <Chip tone="alert">Messages paused</Chip>
        {:else}
          <Chip tone="ink">
            <span class="size-[7px] shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
            Sending
          </Chip>
        {/if}
      </div>
    </div>

    <!-- Owner view and Guest signup leave /admin, so they open in a new tab. -->
    <div class="flex flex-wrap items-center gap-2">
      <Button
        href="/dashboard/{data.restaurant.slug}"
        target="_blank"
        rel="noopener"
        variant="outline"
        size="cta-sm"
        class={OUTLINE_BUTTON}
      >
        Owner view
        <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
      </Button>
      <Button
        href={signupPath(data.restaurant.slug)}
        target="_blank"
        rel="noopener"
        variant="outline"
        size="cta-sm"
        class={OUTLINE_BUTTON}
      >
        Guest signup
        <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
      </Button>

      {#if data.restaurants.length > 1}
        <RestaurantSwitcher
          restaurants={data.restaurants}
          current={data.restaurant}
          baseOf={(rest) => `/admin/restaurants/${rest.id}`}
        >
          {#snippet trigger(props)}
            <Button
              {...props}
              variant="outline"
              size="cta-sm"
              class={OUTLINE_BUTTON}
              aria-label="Switch restaurant, currently {data.restaurant.name}"
            >
              Switch restaurant
              <ChevronsUpDownIcon data-icon="inline-end" class="text-muted-foreground" />
            </Button>
          {/snippet}
        </RestaurantSwitcher>
      {/if}
    </div>
  </div>

  <TabRail label="{data.restaurant.name} sections" {tabs} class="pb-1" />
</div>

{@render children()}
