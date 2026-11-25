<script lang="ts">
  import Logo from '#lib/assets/logo.svelte';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

  // Which of the two sign-in steps the reader is on. Only the caption changes
  // with it: the panel itself stays put, because a picture that re-shuffles
  // under someone typing a code pulls the eye off the field they are in.
  let { step, expiryMinutes }: { step: 'email' | 'code'; expiryMinutes: number } = $props();
</script>

<!--
  The owner's side of the door: a charcoal panel with one flat amber disc in
  the top corner, the mark in the lamp colour and the caption in white over
  grey. It is the left half of the page from `lg` up and a short band across
  the top below that.

  Pinned in both themes, deliberately, like `signup-preview.svelte` and
  the pitch deck: a designed object is not repainted because the
  reader flipped the site to dark. Every colour here is a literal `oklch()`.
  The form beside it stays fully themed, so a dark-mode owner still gets a
  dark form; only the panel is fixed.

  The disc sits clear of the mark above it and the caption below it, so no
  text ever runs over the lamp.
-->
<aside
  class="panel relative flex flex-col justify-between gap-8 overflow-hidden px-6 py-8 sm:px-10 lg:w-[45%] lg:shrink-0 lg:p-12 xl:p-14"
>
  <!-- One flat disc. No gradient, no blur: it is a lamp, not a glow. -->
  <div class="disc" aria-hidden="true"></div>

  <!-- The header is gone on this route, so the wordmark is the way back out. -->
  <a
    href="/restaurants"
    class="group relative inline-flex w-fit items-center gap-2.5 py-1 transition-opacity hover:opacity-80"
  >
    <span class="flex" aria-hidden="true"><Logo class="size-7 text-primary sm:size-8" /></span>
    <span class="font-display text-lg sm:text-xl">CustomersFly</span>
    <span
      class="ml-1 inline-flex items-center gap-1 text-xs opacity-0 transition-opacity group-hover:opacity-70 group-focus-visible:opacity-70"
    >
      <ArrowLeftIcon class="size-3" />
      Home
    </span>
  </a>

  <!-- On a phone's code step only the wordmark stays: the caption is the 200px
       the six slots and the Sign in button need once the keyboard is up. -->
  <div class={['relative max-w-[34ch]', step === 'code' && 'max-lg:hidden']}>
    {#if step === 'code'}
      <p class="font-display text-2xl text-balance lg:text-[2.125rem]">
        A code on a ticket, the same kind of paper your guests are handed.
      </p>
      <p class="caption mt-3 hidden text-small leading-relaxed lg:block">
        No password to lose, and none for anyone else to steal. The code expires in {expiryMinutes}
        minutes and works once.
      </p>
    {:else}
      <p class="font-display text-2xl text-balance lg:text-[2.125rem]">
        Every regular starts as a stranger who scanned a card.
      </p>
      <p class="caption mt-3 hidden text-small leading-relaxed lg:block">
        Scan, send, tap. That is the whole machine, and it has been running while you were in the
        kitchen. Sign in to see what landed.
      </p>
    {/if}
  </div>
</aside>

<style>
  /* The pinned charcoal, matched to `--foreground` and `--card` in the light
     palette but written out, because this panel is not themed. */
  .panel {
    /* Charcoal in both modes, drawn here rather than with `bg-foreground`, so the
       base layer cannot re-point the ring: the lamp is the ring on it (10.7:1). */
    --ring: oklch(0.86 0.17 88);
    background: oklch(0.24 0.012 60);
    color: oklch(0.99 0.005 80);
  }

  .caption {
    color: oklch(0.85 0.01 80);
  }

  /* Tucked into the top corner so it is a slice of a circle, never a ball
     floating in the middle of the text. */
  .disc {
    position: absolute;
    top: -7rem;
    right: -8rem;
    width: 17rem;
    height: 17rem;
    border-radius: 50%;
    background: oklch(0.86 0.17 88);
  }

  /* On the narrowest phones a full-size slice reaches the wordmark and the
     caption, so it is a smaller one, further into the corner. */
  @media (width < 22.5rem) {
    .disc {
      right: -9rem;
      width: 14rem;
      height: 14rem;
    }
  }

  @media (width >= 64rem) {
    .disc {
      top: -12.5rem;
      right: -11.25rem;
      width: 28.75rem;
      height: 28.75rem;
    }
  }
</style>
