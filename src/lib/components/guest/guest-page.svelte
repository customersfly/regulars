<script lang="ts">
  import type { Snippet } from 'svelte';
  import { guestAccent } from '$lib/guest-accent';
  import Logo from '$lib/assets/logo.svelte';

  // The shell every guest-facing page renders inside; these routes are
  // BARE_ROUTES, so this is all the chrome there is. `accent` is the
  // restaurant's ink (`$lib/guest-accent`); omitted, it is the house amber.
  let {
    stepper,
    accent = null,
    children
  }: { stepper?: Snippet; accent?: string | null; children: Snippet } = $props();

  let ink = $derived(guestAccent(accent));

  // Marks the document while the paper is mounted, so the `dark` variant in
  // layout.css skips the portalled confirmation dialog as it skips the page.
  $effect(() => {
    document.documentElement.classList.add('guest-paper');
    return () => document.documentElement.classList.remove('guest-paper');
  });
  // Set on :root, not a wrapper: the confirmation dialog is portalled to
  // <body>. `html:root`, not `:root`, because the app stylesheet declares
  // these on `:root` and `.dark` and in dev its styles land after this tag; one
  // extra type selector outranks them without `!important`.
  let inkStyle = $derived(
    `<style>html:root,html:root.dark{--primary-ink:${ink.ink};--mark-soft:${ink.soft};--primary:${ink.fill};--primary-foreground:${ink.onFill};--ring:${ink.fill};}</style>`
  );
</script>

<!-- The guest paper is pinned light whatever mode the device is in, and its
     ground is flat cream rather than the app's warm grey. Pinned on <html>,
     not a wrapper, because the offer page's dialog is portalled to <body>.
     mode-watcher writes `color-scheme` inline, hence the !important. -->
<svelte:head>
  <style>
    :root {
      color-scheme: light !important;
    }
    html:root,
    html:root.dark {
      --background: oklch(0.985 0.012 85);
      --foreground: oklch(0.22 0.02 50);
      --card: oklch(1 0 0);
      --card-foreground: oklch(0.22 0.02 50);
      --popover: oklch(0.985 0.012 85);
      --popover-foreground: oklch(0.22 0.02 50);
      --secondary: oklch(0.96 0.008 80);
      --secondary-foreground: oklch(0.32 0.015 55);
      --muted: oklch(0.94 0.01 80);
      --muted-foreground: oklch(0.45 0.02 60);
      --accent: oklch(0.96 0.008 80);
      --accent-foreground: oklch(0.32 0.015 55);
      --destructive: oklch(0.5 0.17 25);
      --border: oklch(0.86 0.01 80);
      --input: oklch(0.88 0.01 80);
    }
  </style>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html inkStyle}
</svelte:head>

<div class="guest-page flex min-h-svh flex-col bg-background text-foreground">
  {#if stepper}
    {@render stepper()}
  {/if}

  <div class="flex flex-1 flex-col items-center px-4 pt-10 pb-8">
    <div class="w-full max-w-md">
      {@render children()}
    </div>
  </div>

  <p class="flex justify-center pb-7 text-[11px] text-muted-foreground">
    Powered by
    <a href="/" class="ms-1.5 inline-flex items-center gap-1 underline-offset-4 hover:underline">
      <Logo class="size-3.5 text-muted-foreground" />
      <span class="font-display text-[10px] leading-none">CustomersFly</span>
    </a>
  </p>
</div>

<style>
  /* Card stock: the panel every guest page puts its content on. One hard 2px
     drop in the line colour, as `shadow-hard` does in the app. Global on
     purpose: the demo's ordering page mounts on this paper too. */
  .guest-page :global(.paper-card) {
    background-color: var(--card);
    border-radius: 1.5rem;
    box-shadow: 0 2px 0 var(--border);
  }
</style>
