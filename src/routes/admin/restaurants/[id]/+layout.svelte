<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import { page } from '$app/state';
  import { rail } from '$lib/actions/rail';
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import Chip from '$lib/components/admin/chip.svelte';
  import MarkTile from '$lib/components/admin/mark-tile.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  // One restaurant's band inside the admin console: identity, the doors out
  // (Owner view, Guest signup, the switcher) and the rail of its five pages.
  // This band is the second level of navigation, so its child pages carry no
  // back link and never repeat the name.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}`);
  let paused = $derived(data.restaurant.pausedAt !== null);
  let switcherOpen = $state(false);

  let sections = $derived([
    { href: base, label: 'Overview', count: 0 },
    { href: `${base}/customers`, label: 'Customers', count: 0 },
    { href: `${base}/offers`, label: 'Offers', count: 0 },
    { href: `${base}/sends`, label: 'Failed sends', count: data.failedSends },
    { href: `${base}/qr`, label: 'QR & print', count: 0 }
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
        <Popover.Root bind:open={switcherOpen}>
          <Popover.Trigger>
            <!-- A disclosure button, not a combobox: bits-ui points `aria-controls` at a dialog. -->
            {#snippet child({ props })}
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

  <!-- The scroller carries the fade: a mask fades everything its element paints. -->
  <nav
    use:rail
    class="-mx-4 overflow-x-auto rail-fade px-4 pb-1"
    aria-label="{data.restaurant.name} sections"
  >
    <div class="inline-flex gap-1 rounded-3xl bg-card p-1 shadow-hard">
      {#each sections as section (section.href)}
        {@const current = isCurrent(section.href)}
        <a
          href={section.href}
          class={cn(
            'flex items-center rounded-lg px-4 py-2.5 text-[15px] whitespace-nowrap',
            current ? 'bg-foreground font-bold text-background' : 'font-medium'
          )}
          aria-current={current ? 'page' : undefined}
        >
          {section.label}{#if section.count}<span class="tabular-nums">
              &nbsp;· {section.count}</span
            >{/if}
        </a>
      {/each}
    </div>
  </nav>
</div>

{@render children()}
