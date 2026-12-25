<script lang="ts">
  import { brand } from '#lib/brand.js';
  import Mark from '#lib/components/mark.svelte';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

  // Only the caption follows the step: a picture that reshuffles under someone typing a
  // code pulls the eye off the field they are in.
  let { step, expiryMinutes }: { step: 'email' | 'code'; expiryMinutes: number } = $props();
</script>

<!--
  The owner's side of the door: a charcoal panel with one flat amber disc in the top corner,
  the left half of the page from `lg` and a short band across the top below that. Pinned in
  both themes like the other printed objects, so every colour is a literal `oklch()`; the form
  beside it stays themed. The disc sits clear of the mark and the caption.
-->
<aside
  class="panel relative flex flex-col justify-between gap-8 overflow-hidden px-6 py-8 sm:px-10 lg:w-[45%] lg:shrink-0 lg:p-12 xl:p-14"
>
  <div class="disc" aria-hidden="true"></div>

  <!-- This route has no header, so the wordmark is the way back out. -->
  <a
    href="/"
    class="group relative inline-flex w-fit items-center gap-2.5 py-1 transition-opacity hover:opacity-80"
  >
    <Mark mono class="lamp size-7 sm:size-8" />
    <span class="font-display text-lg sm:text-xl">{brand.name}</span>
    <span
      class="ml-1 inline-flex items-center gap-1 text-xs opacity-0 transition-opacity group-hover:opacity-70 group-focus-visible:opacity-70"
    >
      <ArrowLeftIcon class="size-3" />
      Home
    </span>
  </a>

  <!-- On a phone's code step only the wordmark stays: the caption's height is what the six
       slots and the button need once the keyboard is up. -->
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
        Every regular starts as a stranger who scanned a code.
      </p>
      <p class="caption mt-3 hidden text-small leading-relaxed lg:block">
        Scan, join, come back. That is the whole machine, and it has been running while you were in
        the kitchen. Sign in to see what landed.
      </p>
    {/if}
  </div>
</aside>

<style>
  /* The light palette's charcoal and cream, written out because this panel is not themed.
     The lamp is the focus ring on it (10.7:1). */
  .panel {
    --ring: oklch(0.86 0.17 88);
    background: oklch(0.24 0.012 60);
    color: oklch(0.99 0.005 80);
  }

  .panel :global(.lamp) {
    color: oklch(0.86 0.17 88);
  }

  .caption {
    color: oklch(0.85 0.01 80);
  }

  /* Tucked into the corner so it is a slice of a circle, never a ball in the text. */
  .disc {
    position: absolute;
    top: -7rem;
    right: -8rem;
    width: 17rem;
    height: 17rem;
    border-radius: 50%;
    background: oklch(0.86 0.17 88);
  }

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
