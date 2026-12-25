<script lang="ts">
  import { brand } from '#lib/brand.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
</script>

<!--
  The last door out of the page, and the second charcoal block. One flat amber disc, bottom
  right, in the one corner no line of text reaches: the copy stops at the left column and the
  one action sits at the top of the right one. It offers one thing, the people behind the
  software running it for you, as a plain link: the demo keeps the page's only amber button.
-->
<section class="px-4 pb-10 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto grid w-full max-w-7xl gap-10 overflow-hidden rounded-4xl bg-foreground px-6 py-12 text-background sm:px-10 sm:py-16 lg:min-h-[26rem] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-14 lg:px-16"
  >
    <div
      class="pointer-events-none absolute -right-24 -bottom-28 size-56 rounded-full bg-primary lg:-right-20 lg:-bottom-24 lg:size-80"
      aria-hidden="true"
    ></div>

    <div class="relative flex flex-col gap-4">
      <h2 class="font-display text-[clamp(2.5rem,7vw,5.5rem)] leading-[0.85] text-balance">
        Rather have it run for you?
      </h2>
      <p class="max-w-[40ch] text-lg leading-relaxed text-pretty opacity-85">
        The people who make {brand.name} will set it up for your restaurant and keep it running: the
        signup page, the QR codes for your tables, the offers and the messages. Tell us about your
        place and we’ll take it from there.
      </p>
    </div>

    <div class="relative flex flex-wrap items-center gap-4 lg:justify-end lg:pt-3">
      <a
        class="inline-flex min-h-11 items-center gap-2 px-2 font-display text-[1.75rem] underline decoration-2 underline-offset-[6px] hover:decoration-primary"
        href="/contact"
      >
        Write to us
        <ArrowRightIcon class="size-6" aria-hidden="true" />
      </a>
    </div>
  </div>
</section>
