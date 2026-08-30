<script lang="ts">
  import { page } from '$app/state';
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

  /**
   * The dashboard's own header band, and the one place the restaurant is
   * identified.
   *
   * Identity belongs to the layout, not to each page: before this every tab
   * opened with its own `<h1>{restaurantName}</h1>` — except Campaigns, which
   * opened with nothing — so the same restaurant was named three different
   * ways across three tabs and the pause banner appeared on only one of them.
   * Here the band says whose dashboard this is and whether it is sending, and
   * each page below is free to lead with its own work.
   *
   * The ambient wash is the landing page's, deliberately: an owner who
   * arrives from the marketing site should not feel handed off to a different
   * product at the login boundary.
   */
  let base = $derived(`/dashboard/${data.restaurant.slug}`);
  let links = $derived([
    { href: base, label: 'Results', icon: TrendingUpIcon },
    { href: `${base}/campaigns`, label: 'Campaigns', icon: MegaphoneIcon },
    { href: `${base}/settings`, label: 'Settings', icon: SlidersHorizontalIcon },
    ...(data.admin
      ? [{ href: `/admin/restaurants/${data.restaurant.id}`, label: 'Admin', icon: ShieldIcon }]
      : [])
  ]);

  // The switcher is a searchable list behind a button rather than a row of
  // pills: an owner with three restaurants could scan a row, but an admin sees
  // every restaurant on the system, and a row of forty is neither scannable nor
  // navigable by keyboard. Each entry is a real link, so a switch is an
  // ordinary navigation — back button, middle-click and all. ("Searchable
  // list", not "combobox" — see the trigger below for why the role went.)
  let switcherOpen = $state(false);

  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  /**
   * The same *section* under a different restaurant — Results stays Results,
   * Campaigns stays Campaigns.
   *
   * Deliberately not a straight swap on the whole path. Anything deeper than
   * the section names a specific record: a broadcast belongs to one restaurant,
   * so carrying its id across produces a URL whose campaign the new restaurant
   * does not own, and `getBroadcast` is scoped, so the switch would land on
   * "that campaign no longer exists" — true, but a baffling thing to say to
   * someone who just clicked their own restaurant's name. Dropping to the
   * section is the honest equivalent.
   */
  function switchTo(slug: string): string {
    const rest = page.url.pathname.slice(base.length).split('/').filter(Boolean);
    const section = rest[0] ? `/${rest[0]}` : '';
    return `/dashboard/${slug}${section}`;
  }
</script>

<header class="relative overflow-hidden border-b border-border/70 bg-card/40">
  <!-- The landing page's warm wash, at a quarter of the volume: enough to
       place the app in the same world, not enough to compete with a chart. -->
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div class="absolute -top-40 -right-24 size-96 rounded-full bg-primary/10 blur-3xl"></div>
    <div
      class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-size-[26px_26px] mask-[radial-gradient(ellipse_60%_130%_at_25%_0%,black,transparent)] opacity-60"
    ></div>
  </div>

  <div class="relative mx-auto w-full max-w-5xl px-4 pt-7">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
      <!-- The same mark the guest sees: `brand-mark` is the one component that
           answers "logo, or which initial?", so the owner's header and their
           signup page cannot disagree about it. -->
      <BrandMark
        name={data.restaurant.name}
        logoKey={data.restaurant.logoKey}
        class="size-12 text-xl ring-offset-2 sm:size-14 sm:text-2xl"
      />

      <div class="min-w-0 flex-1">
        <p class="text-[0.7rem] font-semibold tracking-[0.18em] text-primary-ink uppercase">
          Your VIP club
        </p>
        <h1
          class="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl"
          title={data.restaurant.name}
        >
          {data.restaurant.name}
        </h1>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- A pause is true of every tab, so it is announced on every tab.
             Stated here as a status rather than as an alert: the page each
             tab opens still explains what it means for what that page shows. -->
        {#if data.restaurant.paused}
          <span
            class="flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive"
          >
            <CirclePauseIcon class="size-3.5" />
            Messages paused
          </span>
        {:else}
          <span
            class="flex items-center gap-1.5 rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground"
          >
            <span class="relative flex size-1.5">
              <span
                class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
              ></span>
              <span class="relative inline-flex size-1.5 rounded-full bg-primary-ink"></span>
            </span>
            Live
          </span>
        {/if}

        {#if data.restaurants.length}
          <Popover.Root bind:open={switcherOpen}>
            <Popover.Trigger>
              <!--
                A plain disclosure button, not a combobox.

                It used to carry `role="combobox"` and show the current
                restaurant as its text, because back then this button was the
                only place the name appeared: the role gave it a *value*, and
                the text is what a reader announces as that value. The name now
                leads the header band beside it, so the button says what it
                does instead.

                The role went with the text, and had to: `Popover.Trigger`
                points `aria-controls` at a dialog, so a combobox here was
                claiming a listbox relationship it never had. bits-ui supplies
                `aria-haspopup`, `aria-expanded` and `aria-controls` itself —
                do not re-declare them here, and do not restore the role
                without also giving the button a value to expose.
              -->
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="outline"
                  size="sm"
                  class="max-w-full justify-between gap-2 rounded-full bg-background/70 sm:w-56"
                  aria-label="Switch restaurant, currently {data.restaurant.name}"
                >
                  <span class="truncate">Switch restaurant</span>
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
                      <!-- Keyed on the slug, which is unique; the name is what the
                           search matches, via keywords, since two restaurants can
                           share one. -->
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

    <!-- A segmented rail rather than an underline: the tabs now sit under a
         title of their own weight, and an underline three sizes below a
         display serif reads as a leftover rule rather than a control. The
         track scrolls on a narrow phone instead of wrapping into two rows. -->
    <nav class="-mx-4 mt-6 overflow-x-auto px-4 pb-4" aria-label="Dashboard sections">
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
