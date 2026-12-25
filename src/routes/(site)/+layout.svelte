<script lang="ts">
  import { page } from '$app/state';
  import { ModeWatcher } from 'mode-watcher';
  import { Toaster } from '#lib/components/ui/sonner/index.js';
  import Header from '#lib/components/header/header.svelte';
  import Footer from '#lib/components/footer.svelte';
  import { routePattern } from '#lib/navigation.js';
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();

  const route = $derived(routePattern(page.route.id));

  // Routes that show no header or footer, until one fails: then the error page has both.
  const BARE_ROUTES = new Set(['/pitch', '/demo/ordering', '/login']);
  const bare = $derived(!page.error && BARE_ROUTES.has(route));

  // The signed-in surfaces get the slim chrome.
  const app = $derived(route.startsWith('/dashboard') || route.startsWith('/admin'));
</script>

<!-- Its pre-paint script is written by hooks.server.ts, where it can carry the CSP nonce. -->
<ModeWatcher defaultMode="light" disableHeadScriptInjection />

<Toaster />

<div class="flex min-h-svh flex-col">
  {#if !bare}
    <!-- The first stop for a keyboard: past the header to the page. Shown only when focused. -->
    <a
      href="#main"
      class="sr-only z-60 rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      Skip to content
    </a>
    <Header {app} />
  {/if}

  <!-- pt matches the fixed header (12px offset + 56px pill). `tabindex` lets the skip link
       move focus here; a click never lands on it, so it draws no ring. -->
  <main id="main" tabindex="-1" class={['flex flex-1 flex-col outline-none', !bare && 'pt-17']}>
    {@render children()}
  </main>

  {#if !bare}
    <Footer {app} />
  {/if}
</div>
