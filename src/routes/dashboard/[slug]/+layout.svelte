<script lang="ts">
  import { page } from '$app/state';
  import { rail } from '$lib/actions/rail';
  import { Button } from '$lib/components/ui/button';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // The dashboard's header band, and the one place the restaurant is
  // identified; each page below leads with its own work. No icons on the
  // tabs: the segmented pill is a control, and a row of glyphs inside it
  // reads as five things rather than one.
  let base = $derived(`/dashboard/${data.restaurant.slug}`);
  let links = $derived([
    { href: base, label: 'Results' },
    { href: `${base}/campaigns`, label: 'Campaigns' },
    { href: `${base}/settings`, label: 'Settings' },
    ...(data.admin ? [{ href: `/admin/restaurants/${data.restaurant.id}`, label: 'Admin' }] : [])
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

<div class="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pt-7 sm:px-6">
  <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
    <div class="flex min-w-0 items-center gap-3.5 sm:gap-4">
      <!-- The same `brand-mark` the guest sees, so the two cannot disagree. -->
      <BrandMark name={data.restaurant.name} logoKey={data.restaurant.logoKey} size="band" />

      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h1 class="truncate font-display text-3xl sm:text-4xl" title={data.restaurant.name}>
          {data.restaurant.name}
        </h1>

        <!-- A pause is true of every tab, so it is announced on every tab. -->
        {#if data.restaurant.paused}
          <span
            class="flex shrink-0 items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1.5 text-[0.8125rem] font-bold text-destructive"
          >
            <CirclePauseIcon class="size-3.5" />
            Messages paused
          </span>
        {:else if data.restaurant.demo}
          <!-- No dot: the dot says "live", and these figures are generated. -->
          <span
            class="shrink-0 rounded-full bg-muted px-3 py-1.5 text-[0.8125rem] font-bold text-muted-foreground"
          >
            Demo · sample figures
          </span>
        {:else}
          <span
            class="flex shrink-0 items-center gap-2 rounded-full bg-foreground px-3 py-1.5 text-[0.8125rem] font-bold text-background"
          >
            <span class="size-1.75 rounded-full bg-primary"></span>
            Live
          </span>
        {/if}
      </div>
    </div>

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
              size="cta-sm"
              class="rounded-[0.875rem] border-2 font-bold max-sm:ml-auto"
              aria-label="Switch restaurant, currently {data.restaurant.name}"
            >
              <ChevronDownIcon data-icon="inline-start" class="text-muted-foreground" />
              Switch restaurant
            </Button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Content class="min-w-72 p-0" align="end">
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

  <!-- The track scrolls on a narrow phone; `rail` fades a clipped edge and keeps the current tab in view. -->
  <nav
    use:rail
    class="-mx-4 overflow-x-auto rail-fade px-4 sm:-mx-6 sm:px-6"
    aria-label="Dashboard sections"
  >
    <div class="inline-flex gap-1 rounded-xl bg-card p-1 shadow-hard">
      {#each links as link (link.href)}
        {@const current = isCurrent(link.href)}
        <a
          href={link.href}
          class={cn(
            'rounded-[0.625rem] px-4 py-2.5 text-[0.9375rem] whitespace-nowrap transition-colors',
            current
              ? 'bg-foreground font-bold text-background'
              : 'font-medium text-foreground hover:bg-muted'
          )}
          aria-current={current ? 'page' : undefined}
        >
          {link.label}
        </a>
      {/each}
    </div>
  </nav>
</div>

{@render children()}
