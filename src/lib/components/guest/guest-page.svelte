<script lang="ts">
  import type { Snippet } from 'svelte';
  import { GUEST_PAPER, guestAccent } from '#lib/guest-accent.js';
  import { brand } from '#lib/brand.js';
  import Mark from '#lib/components/mark.svelte';

  /**
   * The shell every guest page renders inside; the `(guest)` layout adds nothing, so this
   * is all the chrome there is. `accent` is the restaurant's ink key; omitted, the house amber.
   */
  let {
    stepper,
    accent = null,
    children,
  }: { stepper?: Snippet; accent?: string | null; children: Snippet } = $props();

  let ink = $derived(guestAccent(accent));

  // Marks the document while the paper is mounted, so the `dark` variant skips a dialog
  // portalled to <body> as it skips the page.
  $effect(() => {
    document.documentElement.classList.add('guest-paper');
    return () => document.documentElement.classList.remove('guest-paper');
  });

  // Pinned on :root, not a wrapper, because a dialog is portalled to <body>. `html:root`
  // outranks the app stylesheet's `:root` and `.dark` without `!important`, even when dev
  // injects that stylesheet after this tag. mode-watcher writes `color-scheme` inline.
  const paperStyle = `<style>:root{color-scheme:light !important;}html:root,html:root.dark{${Object.entries(
    GUEST_PAPER,
  )
    .map(([name, value]) => `--${name}:${value};`)
    .join('')}}</style>`;
  let inkStyle = $derived(
    `<style>html:root,html:root.dark{--primary-ink:${ink.ink};--mark-soft:${ink.soft};--primary:${ink.fill};--primary-foreground:${ink.onFill};--ring-base:${ink.ink};--ring:${ink.ink};}</style>`,
  );
</script>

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
      href="/"
      class="ms-1.5 inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline"
    >
      <Mark mono class="size-3 text-muted-foreground" />
      <span class="font-display text-[11px] leading-none">{brand.name}</span>
    </a>
  </p>
</div>

<style>
  /* Card stock: the panel every guest page puts its content on, with the app's one hard
     2px drop. Global on purpose: the demo's ordering page mounts on this paper too. */
  .guest-page :global(.paper-card) {
    background-color: var(--card);
    border-radius: var(--radius-3xl);
    box-shadow: 0 2px 0 var(--border);
  }
</style>
