<script lang="ts">
  import Logo from '$lib/assets/logo.svelte';
  import DocketSpike from '$lib/components/login/docket-spike.svelte';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

  // Which of the two sign-in steps the reader is on. Only the caption below the
  // dockets changes with it — the spike itself stays put, because paper that
  // re-shuffles itself under someone typing a code is paper that pulls the eye
  // away from the field they are typing into.
  let { step }: { step: 'email' | 'code' } = $props();
</script>

<!--
  The owner's side of the loop, drawn as the thing a restaurant already has on
  the counter: three dockets on a spike. It is the left half of the page from
  `lg` up and a short band across the top below that — the spike is what goes,
  because a stack of paper squeezed above a form on a phone is a stack nobody
  can read. The wordmark and the line stay at every width, since they are what
  make this a CustomersFly page rather than a form.

  Pinned to an espresso night in both themes, deliberately. This is a designed
  artefact rather than a page — the same call `table-card.svelte` and
  `signup-preview.svelte` make, and the reason `.light` exists for the pitch
  deck: a picture that repaints itself because the reader flipped the site to
  dark is no longer the picture. The form beside it stays fully themed, so a
  dark-mode owner still gets a dark form; only the panel is fixed.
-->
<aside
  class="panel grain relative flex flex-col justify-between overflow-hidden px-6 py-8 sm:px-10 lg:w-[46%] lg:shrink-0 lg:p-10 xl:w-[50%] xl:p-14"
>
  <!-- Warm ambient light, the same composition the landing hero uses: two soft
       amber pools and a dot grid masked to the middle. -->
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div
      class="absolute inset-0 mask-[radial-gradient(ellipse_70%_60%_at_50%_42%,black,transparent)]
      bg-size-[26px_26px] opacity-70"
      style="background-image: radial-gradient(oklch(0.8 0.152 78 / 0.5) 1px, transparent 1px)"
    ></div>
    <div
      class="absolute -top-44 -left-36 size-[32rem] rounded-full blur-3xl"
      style="background: oklch(0.8 0.152 78 / 0.1)"
    ></div>
    <!-- The pool the dockets hang in, so the paper is lit rather than floating
         on flat brown. -->
    <div
      class="absolute top-1/3 left-1/2 size-[26rem] -translate-x-1/2 rounded-full blur-3xl"
      style="background: oklch(0.8 0.152 78 / 0.11)"
    ></div>
    <div
      class="absolute -right-48 -bottom-56 size-[36rem] rounded-full blur-3xl"
      style="background: oklch(0.5632 0.1206 66 / 0.16)"
    ></div>
    <!-- Vignette: the panel is a photograph, and its edges fall off. -->
    <div
      class="absolute inset-0"
      style="background: radial-gradient(ellipse 78% 68% at 50% 45%, transparent 40%,
      oklch(0.11 0.012 48 / 0.75))"
    ></div>
  </div>

  <!-- The header is gone on this route, so the wordmark is the way back out. -->
  <a
    href="/"
    class="group relative inline-flex w-fit items-center gap-3 rounded-full py-1 transition-opacity hover:opacity-80"
  >
    <Logo class="size-8" />
    <span class="font-display text-lg font-semibold tracking-tight">CustomersFly</span>
    <span
      class="ml-1 inline-flex items-center gap-1 text-[0.7rem] opacity-0 transition-opacity group-hover:opacity-70"
    >
      <ArrowLeftIcon class="size-3" />
      Home
    </span>
  </a>

  <div class="relative hidden flex-1 items-center justify-center py-10 lg:flex">
    <DocketSpike />
  </div>

  <div class="relative max-w-md">
    <!-- Hand-drawn rule, the same gesture the landing hero underlines
         "regulars" with. Drawn on once; `--draw-length` is the path's own
         length, and the reduced-motion block in layout.css clears the offset
         so it is simply present rather than never appearing. -->
    <svg
      class="mt-7 mb-4 w-20 lg:mt-0 lg:mb-6 lg:w-28"
      height="10"
      viewBox="0 0 120 10"
      fill="none"
      aria-hidden="true"
      style="color: oklch(0.8 0.152 78)"
    >
      <path
        class="animate-draw"
        style="--draw-length: 124; stroke-dasharray: 124"
        d="M3 6.5C26 2.6 62 1.9 87 4.2C99 5.2 108 6.4 117 4"
        stroke="currentColor"
        stroke-width="4"
        stroke-linecap="round"
      />
    </svg>

    {#if step === 'code'}
      <p
        class="font-display text-[1.4rem] leading-[1.15] font-semibold text-balance lg:text-[1.75rem]"
      >
        A code on a ticket — the same kind of paper your guests are handed.
      </p>
      <p
        class="mt-3 hidden text-[0.95rem] leading-relaxed lg:block"
        style="color: oklch(0.7197 0.0217 60)"
      >
        No password to lose, and none for anyone else to steal. The code expires on its own — the
        clock beside it is the real one — and then it is paper in the bin.
      </p>
    {:else}
      <p
        class="font-display text-[1.4rem] leading-[1.15] font-semibold text-balance lg:text-[1.75rem]"
      >
        Every regular starts as a stranger who scanned a card.
      </p>
      <p
        class="mt-3 hidden text-[0.95rem] leading-relaxed lg:block"
        style="color: oklch(0.7197 0.0217 60)"
      >
        Scan, send, tap — that is the whole machine, and it has been running while you were in the
        kitchen. Sign in to see what landed on the spike.
      </p>
    {/if}
  </div>
</aside>

<style>
  /* The pinned espresso, and the one hairline that separates the artefact from
     the form beside it. Amber rather than a token, because the panel is fixed
     and its edge has to read against a cream page and a dark one alike. */
  .panel {
    background: oklch(0.155 0.014 48);
    color: oklch(0.9505 0.0122 78);
    border-bottom: 1px solid oklch(0.8 0.152 78 / 0.16);
  }

  @media (width >= 64rem) {
    .panel {
      border-bottom: 0;
      border-right: 1px solid oklch(0.8 0.152 78 / 0.16);
    }
  }
</style>
