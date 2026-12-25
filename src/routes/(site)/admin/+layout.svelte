<script lang="ts">
  import { page } from '$app/state';
  import TabRail, { type RailTab } from '#lib/components/tab-rail.svelte';
  import { consoleSections, routePattern } from '#lib/navigation.js';
  import type { LayoutProps } from './$types';

  // The console's opening: its name and its sections. Each page below carries its own `h1`.
  let { data, children }: LayoutProps = $props();

  // The phone menu's list; the leads tab carries the count.
  let tabs: RailTab[] = $derived(
    consoleSections(page.url.pathname).map((tab) =>
      tab.href === '/admin/leads' ? { ...tab, count: data.leadCount } : tab,
    ),
  );

  // Under a restaurant, or creating one, the console steps back to a single line.
  let child = $derived(routePattern(page.route.id).startsWith('/admin/restaurants/'));
</script>

{#if child}
  <nav
    aria-label="Admin console"
    class="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-6 text-sm sm:px-6"
  >
    <span class="font-bold">Admin console</span>
    <span class="text-muted-foreground" aria-hidden="true">/</span>
    <a href="/admin" class="font-medium underline underline-offset-[3px]">All restaurants</a>
  </nav>
{:else}
  <header class="mx-auto w-full max-w-6xl px-4 pt-7 sm:px-6">
    <p class="text-sm font-bold">Admin console</p>
    <TabRail label="Admin sections" {tabs} class="mt-3 pb-1" />
  </header>
{/if}

<!-- The owner dashboard's width, so Owner view does not change the frame. -->
<div class="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
  {@render children()}
</div>
