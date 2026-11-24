<script lang="ts">
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
</script>

<!--
  The last block and the page's one door, again: /contact. Navy with the light
  blue button, and one ring in the corner no line of text reaches.
-->
<section class="px-4 pb-12 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto flex w-full max-w-7xl flex-col items-start gap-8 overflow-hidden rounded-4xl bg-foreground px-6 py-14 text-background sm:px-10 sm:py-16 lg:px-16 lg:py-20"
  >
    <div
      class="pointer-events-none absolute -right-20 -bottom-28 size-48 rounded-full border-[2rem] border-primary sm:-right-24 sm:-bottom-32 sm:size-72 sm:border-[3rem] lg:-right-16 lg:size-96"
      aria-hidden="true"
    ></div>

    <div class="relative flex max-w-2xl flex-col gap-4">
      <h2
        class="text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-balance"
      >
        Opening soon? Let’s get your site finished.
      </h2>
      <p class="max-w-[44ch] text-lg leading-relaxed text-pretty opacity-85">
        Tell us about the practice and when you open. A person reads it and writes back.
      </p>
    </div>

    <Button href="/contact" variant="cta" size="cta" class="relative rounded-full">
      Talk to us
      <ArrowRightIcon />
    </Button>
  </div>
</section>
