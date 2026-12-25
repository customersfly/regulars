<script lang="ts">
  import './layout.css';
  import { afterNavigate, beforeNavigate } from '$app/navigation';
  import { navigating } from '$app/state';
  import type { LayoutProps } from './$types';

  // What every document gets. The header, footer, theme and toasts belong to `(site)`; a
  // guest page sits in `(guest)` and downloads none of them.
  let { children }: LayoutProps = $props();

  // Smooth scrolling is for a link within the page. Going to another page lands at its top at
  // once: animated, the jump shows the old scroll position sliding away under the new page.
  beforeNavigate(({ from, to }) => {
    const samePage = from?.url.pathname === to?.url.pathname && from?.url.search === to?.url.search;
    if (!samePage) document.documentElement.style.scrollBehavior = 'auto';
  });
  afterNavigate(() => {
    document.documentElement.style.scrollBehavior = '';
  });

  // Navigation progress, held back 150ms so a fast navigation never flashes it.
  let loading = $state(false);
  $effect(() => {
    if (!navigating.to) {
      loading = false;
      return;
    }
    const timer = setTimeout(() => (loading = true), 150);
    return () => clearTimeout(timer);
  });
</script>

<svelte:head>
  <link rel="icon" href="/favicon.ico" sizes="32x32" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
</svelte:head>

<!-- Above the z-50 header; the status line under it says the same thing in words. -->
{#if loading}
  <div class="fixed inset-x-0 top-0 z-60 h-0.5 overflow-hidden" aria-hidden="true">
    <div class="nav-progress h-full bg-primary"></div>
  </div>
{/if}
<div class="sr-only" role="status">{loading ? 'Loading' : ''}</div>

{@render children()}

<style>
  /* An indeterminate sweep: the bar claims no progress. */
  .nav-progress {
    width: 33%;
    animation: nav-sweep 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }

  @keyframes nav-sweep {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(300%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .nav-progress {
      width: 100%;
      opacity: 0.6;
      animation: none;
    }
  }
</style>
