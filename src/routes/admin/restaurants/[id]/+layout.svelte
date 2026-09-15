<script lang="ts">
  import { page } from '$app/state';
  import { rail } from '$lib/actions/rail';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import GaugeIcon from '@lucide/svelte/icons/gauge';
  import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
  import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  // One restaurant's band inside the admin console: identity, the doors out
  // (Owner view, Guest signup, the switcher) and the rail of its five pages.
  // The palette is the console's, not the owner dashboard's: no amber.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}`);
  let paused = $derived(data.restaurant.pausedAt !== null);
  let switcherOpen = $state(false);

  let sections = $derived([
    { href: base, label: 'Overview', icon: GaugeIcon, count: 0 },
    { href: `${base}/customers`, label: 'Customers', icon: UsersIcon, count: 0 },
    { href: `${base}/offers`, label: 'Offers', icon: TicketIcon, count: 0 },
    {
      href: `${base}/sends`,
      label: 'Failed sends',
      icon: MailWarningIcon,
      count: data.failedSends
    },
    { href: `${base}/qr`, label: 'QR & print', icon: QrCodeIcon, count: 0 }
  ]);

  // The overview is the bare path, so it is current only when nothing follows it.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  /** The same section under another restaurant; anything deeper names a record and is dropped. */
  function switchTo(id: string): string {
    const rest = page.url.pathname.slice(base.length).split('/').filter(Boolean);
    return `/admin/restaurants/${id}${rest[0] ? `/${rest[0]}` : ''}`;
  }
</script>

<!-- The way back is the console's breadcrumb above this band (`admin/+layout.svelte`). -->
<div class="mb-8 overflow-hidden rounded-2xl border bg-card/50">
  <div class="flex flex-wrap items-center gap-x-4 gap-y-4 px-4 py-5 sm:px-5">
    <BrandMark
      name={data.restaurant.name}
      logoKey={data.restaurant.logoKey}
      size="band"
      class="ring-offset-2 ring-offset-card"
    />

    <div class="min-w-0 flex-1 basis-56">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h1
          class="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl"
          title={data.restaurant.name}
        >
          {data.restaurant.name}
        </h1>
        {#if data.restaurant.isDemo}
          <span
            class="rounded-full border bg-background/70 px-2 py-0.5 text-xs font-medium text-muted-foreground"
          >
            Demo
          </span>
        {/if}
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p class="truncate font-mono text-xs text-muted-foreground">/{data.restaurant.slug}</p>
        {#if paused}
          <span
            class="flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
          >
            <CirclePauseIcon class="size-3.5" />
            Messages paused
          </span>
        {:else}
          <span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span class="size-1.5 rounded-full bg-primary-ink" aria-hidden="true"></span>
            Sending
          </span>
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
        size="sm"
        class="bg-background/70"
      >
        <LayoutDashboardIcon />
        Owner view
        <ExternalLinkIcon data-icon="inline-end" class="size-3 opacity-60" />
      </Button>
      <Button
        href="/{data.restaurant.slug}/vip"
        target="_blank"
        rel="noopener"
        variant="outline"
        size="sm"
        class="bg-background/70"
      >
        <UserPlusIcon />
        Guest signup
        <ExternalLinkIcon data-icon="inline-end" class="size-3 opacity-60" />
      </Button>

      {#if data.restaurants.length > 1}
        <Popover.Root bind:open={switcherOpen}>
          <Popover.Trigger>
            <!-- A disclosure button, not a combobox: bits-ui points `aria-controls` at a dialog. -->
            {#snippet child({ props })}
              <Button
                {...props}
                variant="ghost"
                size="sm"
                class="gap-2 rounded-full text-muted-foreground"
                aria-label="Switch restaurant, currently {data.restaurant.name}"
              >
                Switch restaurant
                <ChevronsUpDownIcon data-icon="inline-end" class="opacity-50" />
              </Button>
            {/snippet}
          </Popover.Trigger>
          <Popover.Content class="w-72 p-0" align="end">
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
                      href={switchTo(rest.id)}
                      onSelect={() => (switcherOpen = false)}
                      aria-current={rest.id === data.restaurant.id ? 'true' : undefined}
                    >
                      <CheckIcon class={cn(rest.id !== data.restaurant.id && 'text-transparent')} />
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

  <!-- The scroller inside carries the fade: a mask fades everything its element paints. -->
  <nav class="border-t bg-background/50" aria-label="{data.restaurant.name} sections">
    <div use:rail class="overflow-x-auto rail-fade px-3 py-2 sm:px-4">
      <div class="inline-flex gap-1">
        {#each sections as section (section.href)}
          {@const Icon = section.icon}
          {@const current = isCurrent(section.href)}
          <a
            href={section.href}
            class={cn(
              'flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors sm:px-3.5',
              current
                ? 'bg-foreground text-background shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
            aria-current={current ? 'page' : undefined}
          >
            <Icon class="size-4" />
            {section.label}
            {#if section.count}
              <span
                class={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  current ? 'bg-background/20' : 'bg-destructive/15 text-destructive'
                )}
              >
                {section.count}
              </span>
            {/if}
          </a>
        {/each}
      </div>
    </div>
  </nav>
</div>

{@render children()}
