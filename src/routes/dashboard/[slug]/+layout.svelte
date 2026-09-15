<script lang="ts">
  import { page } from '$app/state';
  import { rail } from '$lib/actions/rail';
  import { Button } from '$lib/components/ui/button';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import MegaphoneIcon from '@lucide/svelte/icons/megaphone';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // The dashboard's header band, and the one place the restaurant is
  // identified; each page below leads with its own work.
  let base = $derived(`/dashboard/${data.restaurant.slug}`);
  let links = $derived([
    { href: base, label: 'Results', icon: TrendingUpIcon },
    { href: `${base}/campaigns`, label: 'Campaigns', icon: MegaphoneIcon },
    { href: `${base}/settings`, label: 'Settings', icon: SlidersHorizontalIcon },
    ...(data.admin
      ? [{ href: `/admin/restaurants/${data.restaurant.id}`, label: 'Admin', icon: ShieldIcon }]
      : [])
  ]);

  let switcherOpen = $state(false);

  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  /**
   * The same section under a different restaurant. Not the whole path:
   * anything deeper names a record the other restaurant does not own.
   */
  function switchTo(slug: string): string {
    const rest = page.url.pathname.slice(base.length).split('/').filter(Boolean);
    const section = rest[0] ? `/${rest[0]}` : '';
    return `/dashboard/${slug}${section}`;
  }
</script>

<header class="relative overflow-hidden border-b border-border/70 bg-card/40">
  <div class="relative mx-auto w-full max-w-5xl px-4 pt-7">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
      <!-- The same `brand-mark` the guest sees, so the two cannot disagree. -->
      <BrandMark
        name={data.restaurant.name}
        logoKey={data.restaurant.logoKey}
        size="band"
        class="ring-offset-2"
      />

      <div class="min-w-0 flex-1">
        <h1
          class="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl"
          title={data.restaurant.name}
        >
          {data.restaurant.name}
        </h1>
      </div>

      <!-- Its own row on a phone, or the chip and the switcher truncate the h1. -->
      <div class="flex flex-wrap items-center gap-2 max-sm:basis-full">
        <!-- A pause is true of every tab, so it is announced on every tab. -->
        {#if data.restaurant.paused}
          <span
            class="flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive"
          >
            <CirclePauseIcon class="size-3.5" />
            Messages paused
          </span>
        {:else if data.restaurant.demo}
          <!-- No dot: the dot says "live", and these figures are generated. -->
          <span
            class="flex items-center gap-1.5 rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground"
          >
            Demo · sample figures
          </span>
        {:else}
          <span
            class="flex items-center gap-1.5 rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground"
          >
            <span class="size-1.5 rounded-full bg-primary-ink"></span>
            Live
          </span>
        {/if}

        {#if data.restaurants.length}
          <Popover.Root bind:open={switcherOpen}>
            <Popover.Trigger>
              <!-- A plain disclosure button, not a combobox: `Popover.Trigger`
                   points `aria-controls` at a dialog, not a listbox. bits-ui
                   supplies the aria attributes; do not re-declare them. -->
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="outline"
                  size="sm"
                  class="max-w-full justify-between gap-2 rounded-full bg-background/70 max-sm:ml-auto sm:w-56"
                  aria-label="Switch restaurant, currently {data.restaurant.name}"
                >
                  <span class="truncate"
                    ><span class="sm:hidden">Switch</span><span class="max-sm:hidden"
                      >Switch restaurant</span
                    ></span
                  >
                  <ChevronsUpDownIcon data-icon="inline-end" class="opacity-50" />
                </Button>
              {/snippet}
            </Popover.Trigger>
            <Popover.Content class="w-(--bits-popover-anchor-width) min-w-72 p-0" align="end">
              <Command.Root>
                <Command.Input placeholder="Search restaurants…" />
                <Command.List>
                  <Command.Empty>No restaurant found.</Command.Empty>
                  <Command.Group value="restaurants">
                    {#each data.restaurants as rest (rest.id)}
                      <!-- Keyed on the slug, which is unique; two restaurants can share a name. -->
                      <Command.LinkItem
                        value={rest.slug}
                        keywords={[rest.name]}
                        href={switchTo(rest.slug)}
                        onSelect={() => (switcherOpen = false)}
                        aria-current={rest.id === data.restaurant.id ? 'true' : undefined}
                      >
                        <CheckIcon
                          class={cn(rest.id !== data.restaurant.id && 'text-transparent')}
                        />
                        <span class="truncate">{rest.name}</span>
                      </Command.LinkItem>
                    {/each}
                  </Command.Group>
                </Command.List>
              </Command.Root>
            </Popover.Content>
          </Popover.Root>
        {/if}
      </div>
    </div>

    <!-- The track scrolls on a narrow phone; `rail` fades a clipped edge and keeps the current tab in view. -->
    <nav
      use:rail
      class="rail-fade -mx-4 mt-6 overflow-x-auto px-4 pb-4"
      aria-label="Dashboard sections"
    >
      <div class="inline-flex gap-1 rounded-full border bg-background/70 p-1 backdrop-blur-sm">
        {#each links as link (link.href)}
          {@const Icon = link.icon}
          {@const current = isCurrent(link.href)}
          <a
            href={link.href}
            class={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors sm:px-4',
              current
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
            aria-current={current ? 'page' : undefined}
          >
            <Icon class="size-4" />
            {link.label}
          </a>
        {/each}
      </div>
    </nav>
  </div>
</header>

{@render children()}
