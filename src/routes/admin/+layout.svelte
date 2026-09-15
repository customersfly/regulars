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

  // The admin console's header band: the owner dashboard's shape, deliberately
  // not its palette, so an admin can tell the two surfaces apart.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  interface RailLink {
    href: string;
    label: string;
    icon: Component;
    count: number | null;
    /** Leaves the console: opens in a new tab and is never the current tab. */
    external?: boolean;
  }

  let links: RailLink[] = $derived([
    { href: '/admin', label: 'Restaurants', icon: StoreIcon, count: null },
    { href: '/admin/leads', label: 'Demo leads', icon: InboxIcon, count: data.leadCount },
    // A link to the public deck, not a page under /admin: a second copy behind
    // the guard would be a second one to keep in step.
    { href: '/pitch', label: 'Pitch deck', icon: PresentationIcon, count: null, external: true },
    { href: '/admin/handbook', label: 'Handbook', icon: BookOpenIcon, count: null }
  ]);

  // /admin is an allowlist, not a prefix test: it matches everything under it,
  // so do not "simplify" it back to startsWith.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === '/admin'
      ? path === '/admin' || path.startsWith('/admin/restaurants')
      : path.startsWith(href);
  }

  // Inside one restaurant the console steps back to a single line; the
  // restaurant's own band and rail lead.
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

        <!-- `basis-full` on a phone: sharing the line with a real address
           leaves the h1 rendering as "Admi…". -->
        <span
          class="flex max-w-full basis-full items-center gap-2 rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:basis-auto"
        >
          <ShieldIcon class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{data.admin.email}</span>
        </span>
      </div>

      <nav
        use:rail
        class="-mx-4 mt-6 overflow-x-auto rail-fade px-4 pb-4"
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
