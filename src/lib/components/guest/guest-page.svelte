<script lang="ts">
  import type { Snippet } from 'svelte';
  import { guestAccent } from '$lib/guest-accent';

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

<!-- The guest paper is pinned light whatever mode the device is in. Pinned on
     <html>, not a wrapper, because the offer page's dialog is portalled to
     <body>. mode-watcher writes `color-scheme` inline, hence the !important. -->
<svelte:head>
  <style>
    :root {
      color-scheme: light !important;
    }
    :root.dark {
      --background: oklch(0.9818 0.0089 78);
      --foreground: oklch(0.2422 0.0181 44);
      --card: oklch(0.995 0.006 80);
      --card-foreground: oklch(0.2422 0.0181 44);
      --popover: oklch(0.995 0.006 80);
      --popover-foreground: oklch(0.2422 0.0181 44);
      --primary: oklch(0.8 0.152 78);
      --primary-foreground: oklch(0.2137 0.0212 62);
      --primary-ink: oklch(0.54 0.1206 66);
      --secondary: oklch(0.9351 0.0187 80);
      --secondary-foreground: oklch(0.3096 0.0223 44);
      --muted: oklch(0.9451 0.0129 76);
      --muted-foreground: oklch(0.5057 0.0263 47);
      --accent: oklch(0.9401 0.0331 85);
      --accent-foreground: oklch(0.3096 0.0223 44);
      --destructive: oklch(0.577 0.245 27.325);
      --border: oklch(0.9024 0.0164 76);
      --input: oklch(0.9024 0.0164 76);
      --ring: oklch(0.8 0.152 78);
    }
  </style>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html inkStyle}
</svelte:head>

<div class="guest-page flex min-h-svh flex-col text-foreground">
  {#if stepper}
    {@render stepper()}
  {/if}

  <div class="flex flex-1 flex-col items-center px-4 pt-8 pb-10 sm:pt-14">
    <div class="w-full max-w-md">
      {@render children()}
    </div>
  </div>

  <p class="pb-6 text-center text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
    Powered by
    <a href="/" class="font-semibold text-foreground/70 underline-offset-4 hover:underline"
      >CustomersFly</a
    >
  </p>
</div>

<style>
  .guest-page {
    /* The vignette is mixed from the restaurant's ink, not a literal amber. */
    background-color: var(--background);
    background-image:
      radial-gradient(
        90% 90% at 50% 110%,
        color-mix(in oklab, var(--primary-ink) 10%, transparent),
        transparent 60%
      ),
      repeating-linear-gradient(45deg, oklch(0.3 0.03 50 / 0.022) 0 1px, transparent 1px 4px),
      repeating-linear-gradient(-45deg, oklch(0.3 0.03 50 / 0.022) 0 1px, transparent 1px 4px);
  }

  /* Card stock: the panel every guest page puts its content on. Global on purpose. */
  .guest-page :global(.paper-card) {
    background-color: var(--card);
    border: 1px solid oklch(0.2422 0.0181 44 / 0.1);
    border-radius: calc(var(--radius) * 2.6);
    box-shadow:
      0 1px 2px oklch(0.3 0.03 50 / 0.06),
      0 30px 60px -30px oklch(0.3 0.03 50 / 0.28);
  }
</style>
