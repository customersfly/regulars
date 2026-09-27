<script lang="ts">
  import './layout.css';
  import favicon from '$lib/assets/favicon.svg';
  import { navigating, page } from '$app/state';
  import { ModeWatcher } from 'mode-watcher';
  import { Toaster } from '$lib/components/ui/sonner';
  import Header from '$lib/components/header/header.svelte';
  import Footer from '$lib/components/footer.svelte';

  let { children } = $props();

  // Chrome-free routes, matched on the route pattern. The guest routes stay
  // bare even when they fail (each carries its own `+error.svelte`); every
  // other bare route gets the app's error page, header and footer back.
  const GUEST_ROUTES = new Set(['/[slug]/vip', '/go/[token]', '/unsubscribe', '/resubscribe']);
  const BARE_ROUTES = new Set(['/pitch', '/demo/ordering', '/login', ...GUEST_ROUTES]);
  const route = $derived(page.route.id ?? '');
  const bare = $derived(GUEST_ROUTES.has(route) || (!page.error && BARE_ROUTES.has(route)));

  // The signed-in surfaces get the slim chrome.
  const app = $derived(route.startsWith('/dashboard') || route.startsWith('/admin'));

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

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

<ModeWatcher defaultMode="light" />

<Toaster richColors />

<!-- Above the z-50 header; the status line under it says the same thing in words. -->
{#if loading}
  <div class="fixed inset-x-0 top-0 z-60 h-0.5 overflow-hidden" aria-hidden="true">
    <div class="nav-progress h-full bg-foreground"></div>
  </div>
{/if}
<div class="sr-only" role="status">{loading ? 'Loading' : ''}</div>

<div class="flex min-h-svh flex-col">
  {#if !bare}
    <Header {app} />
  {/if}

  <!-- pt matches the fixed header's height (12px offset + 56px pill). -->
  <main class={['flex flex-1 flex-col', !bare && 'pt-17']}>
    {@render children()}
  </main>

  {#if !bare}
    <Footer {app} />
  {/if}
</div>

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
