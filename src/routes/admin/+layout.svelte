<script lang="ts">
  import { page } from '$app/state';
  import TabRail, { type RailTab } from '$lib/components/tab-rail.svelte';
  import type { LayoutData } from './$types';

  // The console's opening: its name and its sections. The name is chrome, not
  // the page's heading: each page below carries its own `h1`. Who is signed in
  // is the site header's account menu.
  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // /admin is an allowlist, not a prefix test: it matches everything under it,
  // so do not "simplify" it back to startsWith.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === '/admin'
      ? path === '/admin' || path.startsWith('/admin/restaurants')
      : path.startsWith(href);
  }

  let tabs: RailTab[] = $derived(
    [
      { href: '/admin', label: 'Restaurants' },
      { href: '/admin/leads', label: 'Demo leads', count: data.leadCount },
      // A link to the public deck, not a page under /admin: a second copy behind
      // the guard would be a second one to keep in step.
      { href: '/pitch', label: 'Pitch deck', external: true },
      { href: '/admin/handbook', label: 'Handbook' }
    ].map((tab) => ({ ...tab, current: !tab.external && isCurrent(tab.href) }))
  );

  // Under a restaurant, or creating one, the console steps back to a single
  // line and the page's own heading leads.
  let child = $derived(page.route.id?.startsWith('/admin/restaurants/') ?? false);
</script>

{#if child}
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
    <p class="font-display text-4xl">Admin console</p>

    <TabRail label="Admin sections" {tabs} class="mt-5 pb-1" />
  </header>
{/if}

<div class="mx-auto w-full max-w-5xl px-4 py-6 sm:py-8">
  {@render children()}
</div>
