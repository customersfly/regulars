<script lang="ts">
  import './layout.css';
  import favicon from '#lib/assets/favicon.svg';
  import { navigating, page } from '$app/state';
  import { routePattern } from '#lib/route-pattern.js';

  // What every document gets. The header, footer, theme and toasts belong to
  // `(site)`; a guest page sits in `(guest)` and downloads none of them.
  let { children } = $props();

  // Google Analytics counts visits to the marketing pages and sees nothing else:
  // a guest's link is a credential. Read once, as a fact about the document,
  // because gtag reports every later history change itself. So a measured
  // document's links are full loads, and the tag never outlives the page. The
  // attribute goes on the body: the menus are portalled there, past any wrapper.
  const MEASURED_ROUTES = new Set(['/', '/restaurants', '/contact', '/demo']);
  const measured = MEASURED_ROUTES.has(routePattern(page.route.id));
  $effect(() => {
    if (measured) document.body.dataset.sveltekitReload = '';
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
  <link rel="icon" href={favicon} />
  {#if measured}
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-BZJ0LV5LMY"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag() {
        dataLayer.push(arguments);
      }
      gtag('js', new Date());
      gtag('config', 'G-BZJ0LV5LMY');
    </script>
  {/if}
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
