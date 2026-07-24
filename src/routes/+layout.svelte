<script lang="ts">
  import './layout.css';
  import favicon from '$lib/assets/favicon.svg';
  import { page } from '$app/state';
  import { ModeWatcher } from 'mode-watcher';
  import { Toaster } from '$lib/components/ui/sonner';
  import Header from '$lib/components/header.svelte';
  import Footer from '$lib/components/footer.svelte';

  let { children } = $props();

  // The pitch deck is a chrome-free, full-viewport experience
  const bare = $derived(page.route.id === '/pitch');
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
