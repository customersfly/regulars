<script lang="ts">
  import './layout.css';
  import favicon from '$lib/assets/favicon.svg';
  import { navigating, page } from '$app/state';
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

  // The signed-in surfaces. Someone reading their results or running the
  // console is not a prospect: the landing nav, its scroll-spy, "Log in", the
  // demo pitch and the sales footer are all addressed to a visitor, and on
  // every page under these two roots they were noise between the reader and
  // the band that says where they are. Both get the slim chrome instead.
  const app = $derived(route.startsWith('/dashboard') || route.startsWith('/admin'));

  // Navigation progress, held back ~150ms so a fast navigation never flashes
  // it: a bar that blinks on every click reads as jitter, and most loads here
  // are quicker than that. It is the only sign a slow load (a cold database,
  // a long history query) has registered the click at all.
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

<!-- Above the z-50 header. Decorative to assistive tech: the status line under
     it says the same thing in words. -->
{#if loading}
  <div class="fixed inset-x-0 top-0 z-60 h-0.5 overflow-hidden" aria-hidden="true">
    <div class="nav-progress h-full bg-primary"></div>
  </div>
{/if}
<div class="sr-only" role="status">{loading ? 'Loading' : ''}</div>

<div class="flex min-h-svh flex-col">
  {#if !bare}
    <Header {app} />
  {/if}

  <!-- pt matches the fixed header's height (12px offset + 56px pill); the landing
       hero pulls itself back up under the transparent header with a negative margin -->
  <main class={['flex flex-1 flex-col', !bare && 'pt-17']}>
    {@render children()}
  </main>

  {#if !bare}
    <Footer {app} />
  {/if}
</div>

<style>
  /* An indeterminate sweep: nothing here knows how far along a load is, so the
     bar claims no progress, only that something is happening. */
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

  /* Still there, still saying "loading", but standing still. */
  @media (prefers-reduced-motion: reduce) {
    .nav-progress {
      width: 100%;
      opacity: 0.6;
      animation: none;
    }
  }
</style>
