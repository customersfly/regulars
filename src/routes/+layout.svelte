<script lang="ts">
  import './layout.css';
  import favicon from '$lib/assets/favicon.svg';
  import { page } from '$app/state';
  import { ModeWatcher } from 'mode-watcher';
  import { Toaster } from '$lib/components/ui/sonner';
  import Header from '$lib/components/header.svelte';
  import Footer from '$lib/components/footer.svelte';

  let { children } = $props();

  // Chrome-free routes: the pitch deck is a full-viewport experience, and the
  // two guest-facing pages (the VIP signup a table QR opens, and the hosted
  // offer the welcome message links to) belong to the restaurant, not to
  // CustomersFly — they paint their own backdrop and carry only a small
  // "Powered by" line. `/login` joins them because it is a full-bleed split:
  // its own half-page artwork has nowhere to go under a fixed header, and a
  // scroll-spy nav offering to jump to landing sections is not what someone
  // holding a six-digit code needs. It carries the wordmark and the two legal
  // links itself. Matched on the route *pattern*, not the resolved path —
  // and only while the route's own page is what renders: an error on one of
  // them (a retired offer link, an unknown slug) shows the app's error page,
  // which wants its header and footer back.
  const BARE_ROUTES = new Set(['/pitch', '/[slug]/vip/[[partner]]', '/go/[token]', '/demo/ordering', '/login']);
  const bare = $derived(!page.error && BARE_ROUTES.has(page.route.id ?? ''));
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

<ModeWatcher defaultMode="light" />

<Toaster richColors />

<div class="flex min-h-svh flex-col">
  {#if !bare}
    <Header />
  {/if}

  <!-- pt matches the fixed header's height (12px offset + 56px pill); the landing
       hero pulls itself back up under the transparent header with a negative margin -->
  <main class={['flex flex-1 flex-col', !bare && 'pt-17']}>
    {@render children()}
  </main>

  {#if !bare}
    <Footer />
  {/if}
</div>
