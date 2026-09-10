<script lang="ts">
  import { page } from '$app/state';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import GaugeIcon from '@lucide/svelte/icons/gauge';
  import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
  import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import SignpostIcon from '@lucide/svelte/icons/signpost';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  /**
   * One restaurant's band inside the admin console.
   *
   * It exists because /admin had two levels of navigation and only ever drew
   * one. The console rail says which *section of the console* you are in; below
   * it, a restaurant has six pages of its own, and those were reachable only
   * as a column of look-alike cards halfway down the overview — so "where do I
   * find this restaurant's guests" was answered by scrolling, and every
   * sub-page then opened with a lone grey back link and no way to reach the
   * owner's view of the same restaurant at all.
   *
   * Three things live here for that reason, and each is true of every page
   * below rather than of one of them:
   *
   * - **Identity** — the guest's own mark, the name, the slug, and whether it
   *   is sending. The same rule the owner dashboard's band follows: a page
   *   below never repeats the name, it leads with its own work.
   * - **The doors that leave /admin** — Owner view and Guest signup, labelled
   *   by whose screen each is rather than by what it contains (decisions.md
   *   §43), and the switcher, which lands on the *same section* of another
   *   restaurant.
   * - **The rail** — the six pages this restaurant has, with the failed-send
   *   count riding on its tab, since that is the one of them that can be
   *   urgent while nothing on the page you are reading says so.
   *
   * The palette is the console's, not the owner dashboard's: no amber wash, an
   * inverted pill under the current tab. §43 is about the two surfaces being
   * told apart at a glance, and a nested band is still this surface.
   */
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
    { href: `${base}/partners`, label: 'Partner signs', icon: SignpostIcon, count: 0 },
    { href: `${base}/qr`, label: 'QR & print', icon: QrCodeIcon, count: 0 }
  ]);

  // The overview is the bare path, so it only counts as current when nothing
  // follows it — otherwise every sub-page would light two tabs.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  /**
   * The same *section* under another restaurant, exactly as the owner
   * dashboard's switcher does it. Anything deeper than the section names a
   * record — `qr/download` is the only one today — and carrying it across
   * would land on another restaurant's copy of a file the admin did not ask
   * for. Dropping to the section is the honest equivalent.
   */
  function switchTo(id: string): string {
    const rest = page.url.pathname.slice(base.length).split('/').filter(Boolean);
    return `/admin/restaurants/${id}${rest[0] ? `/${rest[0]}` : ''}`;
  }
</script>

<div class="mb-8 overflow-hidden rounded-2xl border bg-card/50">
  <!-- The way out, and the way sideways, on one line above the identity: both
       are about leaving this restaurant, and neither is part of it. -->
  <div
    class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-background/50 px-3 py-2 sm:px-4"
  >
    <a
      href="/admin"
      class="flex items-center gap-1.5 rounded-full px-2 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeftIcon class="size-4" />
      All restaurants
    </a>

    {#if data.restaurants.length > 1}
      <Popover.Root bind:open={switcherOpen}>
        <Popover.Trigger>
          <!-- A disclosure button, not a combobox: bits-ui points its
               `aria-controls` at a dialog, and the restaurant's name is stated
               in the band below rather than by this button. Same reasoning as
               the owner dashboard's switcher, which this mirrors. -->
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
                  <!-- Keyed on the slug, which is unique; the name is what the
                       search matches, via keywords, since two restaurants can
                       share one. -->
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

  <div class="flex flex-wrap items-center gap-x-4 gap-y-4 px-4 py-5 sm:px-5">
    <!-- The guest's own mark, so the restaurant an admin knows by its sign is
         the restaurant they see here. `brand-mark` is the one component that
         answers "logo, or which initial?". -->
    <BrandMark
      name={data.restaurant.name}
      logoKey={data.restaurant.logoKey}
      class="size-12 shrink-0 text-xl ring-offset-2 ring-offset-card sm:size-14 sm:text-2xl"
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
        <!-- A pause is true of every tab, so it is announced on every tab —
             the same rule the owner band follows. The page that shows the
             consequence still explains it. -->
        {#if paused}
          <span
            class="flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
          >
            <CirclePauseIcon class="size-3.5" />
            Messages paused
          </span>
        {:else}
          <span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span class="relative flex size-1.5" aria-hidden="true">
              <span
                class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
              ></span>
              <span class="relative inline-flex size-1.5 rounded-full bg-primary-ink"></span>
            </span>
            Sending
          </span>
        {/if}
      </div>
    </div>

    <!-- The two screens this restaurant has that are not ours. Both leave
         /admin, so both open in a new tab and say so with the arrow glyph —
         an admin checking what an owner or a guest sees is mid-task here. -->
    <div class="flex flex-wrap gap-2">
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
    </div>
  </div>

  <nav
    class="overflow-x-auto border-t bg-background/50 px-3 py-2 sm:px-4"
    aria-label="{data.restaurant.name} sections"
  >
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
          <!-- Zero-suppressed: "Failed sends 0" is a number nobody needs, and
               the tab already reads as empty when it is. -->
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
  </nav>
</div>

{@render children()}
