<script lang="ts">
  import { page } from '$app/state';
  import { rail } from '$lib/actions/rail';
  import type { Component } from 'svelte';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import BookOpenIcon from '@lucide/svelte/icons/book-open';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import PresentationIcon from '@lucide/svelte/icons/presentation';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  /**
   * The admin console's header band.
   *
   * Structurally the owner dashboard's band — same mark-then-title-then-rail
   * shape, same segmented pills — and deliberately **not** the same colour.
   * The owner's is warm: an amber eyebrow, an amber pill under the current
   * tab, the restaurant's own logo at the front. This one is grave: no amber
   * anywhere, a shield in place of the logo, and an inverted pill. An admin
   * lands on both surfaces for the same restaurant within a click of each
   * other, and "which of these am I on?" was a question the two answered
   * identically. Now the page says it before anything is read.
   *
   * Keep the two structurally alike anyway. They are one product, and an
   * admin who learns the rail on one surface should not have to learn it
   * twice.
   */
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  interface RailLink {
    href: string;
    label: string;
    icon: Component;
    count: number | null;
    /**
     * Leaves the console. Opens in a new tab, wears the outward arrow the
     * restaurant pages' doors wear (§43), and is never the current tab — an
     * admin reading the deck is not on an admin surface at all.
     */
    external?: boolean;
  }

  let links: RailLink[] = $derived([
    { href: '/admin', label: 'Restaurants', icon: StoreIcon, count: null },
    { href: '/admin/leads', label: 'Demo leads', icon: InboxIcon, count: data.leadCount },
    // The sales deck. A door out rather than a console surface, which is why it
    // is an anchor to the public route and not a page under /admin: the deck is
    // shown to a restaurant owner across a table, and a copy of it behind the
    // admin guard would be a second one to keep in step.
    { href: '/pitch', label: 'Pitch deck', icon: PresentationIcon, count: null, external: true },
    // Last, and deliberately: reference material belongs at the end of a rail
    // rather than between two surfaces an admin is working in.
    { href: '/admin/handbook', label: 'Handbook', icon: BookOpenIcon, count: null }
  ]);

  // /admin matches everything under it, so it only counts as current when the
  // path is exactly that or a restaurant page beneath it. That branch is an
  // allowlist rather than a prefix test, which is the only reason a third tab
  // needed no change here — do not "simplify" it back to startsWith.
  //
  // An external tab is never current, and would not be even without the guard
  // at the call site: no /admin path starts with /pitch. The guard is there to
  // say so on purpose rather than by arithmetic.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === '/admin'
      ? path === '/admin' || path.startsWith('/admin/restaurants')
      : path.startsWith(href);
  }

  /**
   * Inside one restaurant the console steps back to a single line.
   *
   * Those pages carry the restaurant's own band and rail (§44), and under the
   * app header that made the console's title and rail a third tier and the
   * page's own section list a fourth — four rows of navigation before any
   * work. The restaurant is what an admin is working on there, so its band
   * leads and the console shrinks to the way back and the signed-in account.
   */
  let inRestaurant = $derived(page.route.id?.startsWith('/admin/restaurants/[id]') ?? false);
</script>

{#if inRestaurant}
  <div class="border-b border-border/70 bg-card/40">
    <nav
      aria-label="Admin console"
      class="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm"
    >
      <ShieldIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span class="text-muted-foreground">Admin console</span>
      <span class="text-muted-foreground/60" aria-hidden="true">/</span>
      <a href="/admin" class="font-medium text-foreground underline-offset-4 hover:underline">
        All restaurants
      </a>
      <span class="ml-auto truncate text-xs text-muted-foreground max-sm:hidden">
        {data.admin.email}
      </span>
    </nav>
  </div>
{:else}
<header class="relative overflow-hidden border-b border-border/70 bg-card/40">
  <!-- The distinction from the owner's band is the palette alone: no amber
       tint on the eyebrow or the rail, a shield where the logo goes, and an
       inverted pill under the current tab (§43). -->
  <div class="relative mx-auto w-full max-w-5xl px-4 pt-7">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
      <span
        class="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-foreground/5 text-foreground ring-1 ring-foreground/15 ring-offset-2 ring-offset-background"
        aria-hidden="true"
      >
        <ShieldIcon class="size-6" />
      </span>

      <div class="min-w-0 flex-1">
        <h1 class="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl">
          Admin console
        </h1>
      </div>

      <!-- The account, not a decoration: everything under /admin reads every
           restaurant's data, so which account is doing it is worth stating on
           every page. One chip rather than a line plus a badge — "Admin" and
           the address are the same fact.

           `basis-full` on a phone, so it takes its own row rather than
           squeezing the title: sharing the line, an address long enough to be
           real leaves the h1 rendering as "Admi…". -->
      <span
        class="flex max-w-full basis-full items-center gap-2 rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:basis-auto"
      >
        <ShieldIcon class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate">{data.admin.email}</span>
      </span>
    </div>

    <nav
      use:rail
      class="rail-fade -mx-4 mt-6 overflow-x-auto px-4 pb-4"
      aria-label="Admin sections"
    >
      <div class="inline-flex gap-1 rounded-full border bg-background/70 p-1 backdrop-blur-sm">
        {#each links as link (link.href)}
          {@const Icon = link.icon}
          {@const current = !link.external && isCurrent(link.href)}
          <a
            href={link.href}
            target={link.external ? '_blank' : undefined}
            rel={link.external ? 'noopener' : undefined}
            class={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors sm:px-4',
              current
                ? 'bg-foreground text-background shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
            aria-current={current ? 'page' : undefined}
          >
            <Icon class="size-4" />
            {link.label}
            {#if link.external}
              <ArrowUpRightIcon class="size-3.5 opacity-60" aria-hidden="true" />
            {/if}
            <!-- Zero-suppressed: a "0" beside Demo leads is a number nobody
                 needs, and the tab already reads as empty when it is. -->
            {#if link.count}
              <span
                class={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  current ? 'bg-background/20' : 'bg-muted'
                )}
              >
                {link.count}
              </span>
            {/if}
          </a>
        {/each}
      </div>
    </nav>
  </div>
</header>
{/if}

<div class="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
  {@render children()}
</div>
