<script lang="ts">
  import type { Snippet } from 'svelte';
  import { GUEST_PAPER, guestAccent } from '#lib/guest-accent.js';
  import Logo from '#lib/assets/logo.svelte';

  // The shell every guest-facing page renders inside; the `(guest)` layout
  // adds nothing, so this is all the chrome there is. `accent` is the
  // restaurant's ink (`#lib/guest-accent`); omitted, it is the house amber.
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
  const paperStyle = `<style>:root{color-scheme:light !important;}html:root,html:root.dark{${Object.entries(
    GUEST_PAPER
  )
    .map(([name, value]) => `--${name}:${value};`)
    .join('')}}</style>`;
  let inkStyle = $derived(
    `<style>html:root,html:root.dark{--primary-ink:${ink.ink};--mark-soft:${ink.soft};--primary:${ink.fill};--primary-foreground:${ink.onFill};--ring-base:${ink.ink};--ring:${ink.ink};}</style>`
  );
</script>

<!-- The guest paper is pinned light whatever mode the device is in, and its
     ground is flat cream rather than the app's warm grey. Pinned on <html>,
     not a wrapper, because the offer page's dialog is portalled to <body>.
     mode-watcher writes `color-scheme` inline, hence the !important. -->
<svelte:head>
  {@html paperStyle}
  {@html inkStyle}
</svelte:head>

<div class="guest-page flex min-h-svh flex-col bg-background text-foreground">
  {@render stepper?.()}

  <div class="flex flex-1 flex-col items-center px-4 pt-10 pb-8">
    <div class="w-full max-w-md">
      {@render children()}
    </div>
  </div>

  <p class="flex items-center justify-center pb-4 text-[11px] text-muted-foreground">
    Powered by
    <a
      href="/restaurants"
      class="ms-1.5 inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline"
    >
      <!-- The word names the link; the mark beside it is decoration. -->
      <span class="contents" aria-hidden="true">
        <Logo class="size-3.5 text-muted-foreground" />
      </span>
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
    border-radius: var(--radius-3xl);
    box-shadow: 0 2px 0 var(--border);
  }
</style>
