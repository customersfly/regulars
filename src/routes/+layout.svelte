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
  // links itself. Matched on the route *pattern*, not the resolved path.
  //
  // The guest routes stay bare even when they fail. A retired offer link or an
  // unknown slug is still a guest holding a restaurant's card, and each of them
  // carries its own `+error.svelte` on the guest paper — the app's error page,
  // with a "Try the demo" pill and the sales footer, is CustomersFly's funnel
  // interrupting someone else's customer. The email-preference pages are guest
  // pages for the same reason: the guest reached them from a restaurant's mail.
  // Every other bare route wants the app's error page, header and footer back.
  const GUEST_ROUTES = new Set(['/[slug]/vip', '/go/[token]', '/unsubscribe', '/resubscribe']);
  const BARE_ROUTES = new Set(['/pitch', '/demo/ordering', '/login', ...GUEST_ROUTES]);
  const route = $derived(page.route.id ?? '');
  const bare = $derived(GUEST_ROUTES.has(route) || (!page.error && BARE_ROUTES.has(route)));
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
