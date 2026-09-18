<script lang="ts">
  import { page } from '$app/state';
  import { rail } from '$lib/actions/rail';
  import Chip from '$lib/components/admin/chip.svelte';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import { cn } from '$lib/utils';
  import type { LayoutData } from './$types';

  // The admin console's opening: the title, who is signed in, and the segmented
  // pill of its four sections. Inside a restaurant this steps back to a single
  // breadcrumb line, because the restaurant's own band leads there.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  interface RailLink {
    href: string;
    label: string;
    count: number | null;
    /** Leaves the console: opens in a new tab and is never the current tab. */
    external?: boolean;
  }

  let links: RailLink[] = $derived([
    { href: '/admin', label: 'Restaurants', count: null },
    { href: '/admin/leads', label: 'Demo leads', count: data.leadCount },
    // A link to the public deck, not a page under /admin: a second copy behind
    // the guard would be a second one to keep in step.
    { href: '/pitch', label: 'Pitch deck', count: null, external: true },
    { href: '/admin/handbook', label: 'Handbook', count: null }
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
  <nav
    aria-label="Admin console"
    class="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-6 text-sm"
  >
    <span class="font-bold">Admin console</span>
    <span class="text-muted-foreground" aria-hidden="true">/</span>
    <a href="/admin" class="font-medium underline underline-offset-[3px]">All restaurants</a>
  </nav>
{:else}
  <header class="mx-auto w-full max-w-5xl px-4 pt-7">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <h1 class="font-display text-4xl">Admin console</h1>
      <!-- `max-w-full` so a long address wraps inside its pill instead of widening the line. -->
      <Chip tone="ground" class="max-w-full">
        <span class="truncate">{data.admin.email}</span>
      </Chip>
    </div>

    <!-- The scroller carries the fade: a mask fades everything its element paints. -->
    <nav
      use:rail
      class="-mx-4 mt-5 overflow-x-auto rail-fade px-4 pb-1"
      aria-label="Admin sections"
    >
      <div class="inline-flex gap-1 rounded-3xl bg-card p-1 shadow-hard">
        {#each links as link (link.href)}
          {@const current = !link.external && isCurrent(link.href)}
          <a
            href={link.href}
            target={link.external ? '_blank' : undefined}
            rel={link.external ? 'noopener' : undefined}
            class={cn(
              'flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[15px] whitespace-nowrap',
              current ? 'bg-foreground font-bold text-background' : 'font-medium'
            )}
            aria-current={current ? 'page' : undefined}
          >
            {link.label}{#if link.count}<span class="tabular-nums">&nbsp;· {link.count}</span>{/if}
            {#if link.external}
              <ArrowUpRightIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
            {/if}
          </a>
        {/each}
      </div>
    </nav>
  </header>
{/if}

<div class="mx-auto w-full max-w-5xl px-4 py-6 sm:py-8">
  {@render children()}
</div>
