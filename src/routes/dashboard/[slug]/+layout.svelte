<script lang="ts">
  import { page } from '$app/state';
  import { Button } from '$lib/components/ui/button';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // Hand-rolled underline nav, matching the admin layout's. Every href carries
  // the restaurant, so switching is just the same path under a different slug.
  // An admin gets one more tab: the same restaurant's admin page, which is
  // where they came from and where the rest of the record lives.
  let base = $derived(`/dashboard/${data.restaurant.slug}`);
  let links = $derived([
    { href: base, label: 'Results' },
    { href: `${base}/campaigns`, label: 'Campaigns' },
    { href: `${base}/settings`, label: 'Settings' },
    ...(data.admin ? [{ href: `/admin/restaurants/${data.restaurant.id}`, label: 'Admin' }] : [])
  ]);

  // The switcher is a searchable combobox rather than a row of pills: an
  // owner with three restaurants could scan a row, but an admin sees every
  // restaurant on the system, and a row of forty is neither scannable nor
  // navigable by keyboard. Each entry is a real link, so a switch is an
  // ordinary navigation — back button, middle-click and all.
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

<div class="mx-auto w-full max-w-5xl px-4 pt-8">
  {#if data.restaurants.length}
    <div class="pb-4">
      <Popover.Root bind:open={switcherOpen}>
        <Popover.Trigger>
          <!-- The label carries the current restaurant because aria-label
               replaces the button's text in the accessible *name*; the text
               is still exposed as the combobox's *value*, but not every
               browser/reader pair announces that, and a derived label cannot
               go stale. A bare "Switch restaurant" hides the value from some
               readers; no label at all (stock shadcn) hides the purpose. -->
          {#snippet child({ props })}
            <Button
              {...props}
              variant="outline"
              size="sm"
              class="max-w-full justify-between gap-2 sm:w-72"
              role="combobox"
              aria-expanded={switcherOpen}
              aria-label="Switch restaurant, currently {data.restaurant.name}"
            >
              <span class="truncate">{data.restaurant.name}</span>
              <ChevronsUpDownIcon data-icon="inline-end" class="opacity-50" />
            </Button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Content class="w-(--bits-popover-anchor-width) min-w-72 p-0" align="start">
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
                    <CheckIcon class={cn(rest.id !== data.restaurant.id && 'text-transparent')} />
                    <span class="truncate">{rest.name}</span>
                  </Command.LinkItem>
                {/each}
              </Command.Group>
            </Command.List>
          </Command.Root>
        </Popover.Content>
      </Popover.Root>
    </div>
  {/if}

  <nav class="flex gap-6 border-b" aria-label="Dashboard sections">
    {#each links as link (link.href)}
      <a
        href={link.href}
        class="-mb-px border-b-2 pb-3 text-sm font-medium transition-colors {isCurrent(link.href)
          ? 'border-primary-ink text-foreground'
          : 'border-transparent text-muted-foreground hover:text-foreground'}"
        aria-current={isCurrent(link.href) ? 'page' : undefined}
      >
        {link.label}
      </a>
    {/each}
  </nav>
</div>

{@render children()}
