<script lang="ts">
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
</script>

<!--
  The last door out of the page, and the second charcoal block. The mock draws a
  two-field form here; the only thing that sends a message is the action on
  /contact, which wants a message as well as an address, so this carries the
  reader there rather than collecting half a lead on the way. One flat amber
  disc, bottom right, clear of the text.
-->
<section class="px-4 pb-10 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto grid w-full max-w-7xl gap-10 overflow-hidden rounded-4xl bg-foreground px-6 py-12 text-background sm:px-10 sm:py-16 lg:min-h-[26rem] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-14 lg:px-16"
  >
    <!-- The disc takes the one corner no line of text reaches: the copy stops at
         the left column and the CTA sits at the top of the right one. -->
    <div
      class="pointer-events-none absolute -right-24 -bottom-28 size-56 rounded-full bg-primary lg:-right-20 lg:-bottom-24 lg:size-80"
      aria-hidden="true"
    ></div>

    <div class="relative flex flex-col gap-4">
      <h2 class="font-display text-[clamp(2.5rem,7vw,5.5rem)] leading-[0.85] text-balance">
        Want this on your tables?
      </h2>
      <p class="max-w-[40ch] text-lg leading-relaxed text-pretty opacity-85">
        Tell us the restaurant and a good time to talk. A person replies by email, usually the same
        day.
      </p>
    </div>

    <div class="relative flex flex-wrap items-center gap-4 lg:justify-end lg:pt-3">
      <Button href="/contact" variant="cta" size="cta">
        Talk to us
        <ArrowRightIcon />
      </Button>
      <a
        class="px-2 font-display text-lede underline decoration-2 underline-offset-[5px] hover:decoration-primary"
        href="/demo"
      >
        Or try the demo
      </a>
    </div>
  </div>
</section>
