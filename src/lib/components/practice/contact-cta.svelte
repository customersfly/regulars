<script lang="ts">
  import Logo from '#lib/assets/logo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import { PRACTICE_LANDING } from '#lib/components/landing/sections.js';
</script>

<!--
  The last block and the page's one door, again: /contact. The ink as a
  ground, with the mark in light blue in the corner the text stops short of.
-->
<section class="px-4 pb-12 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto flex w-full max-w-7xl flex-col items-start gap-8 overflow-hidden rounded-4xl bg-foreground px-6 py-14 text-background sm:px-10 sm:py-16 lg:px-16 lg:py-20"
  >
    <span
      class="pointer-events-none absolute -right-10 -bottom-16 max-sm:hidden lg:right-6 lg:-bottom-20"
      aria-hidden="true"
    >
      <Logo class="size-72 text-primary lg:size-96" />
    </span>

    <div class="relative flex max-w-3xl flex-col gap-5">
      <h2
        class="text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-balance"
      >
        <!-- Two sentences, a line each where there is room for the second. -->
        Opening soon? <span class="sm:block">Let’s get your site finished.</span>
      </h2>
      <p class="max-w-[44ch] text-lg leading-relaxed text-pretty">
        Tell us about the practice and when you open. A person reads it and writes back.
      </p>
    </div>

    <Button href={PRACTICE_LANDING.contact} variant="cta" size="cta" class="relative rounded-full">
      Talk to us
      <ArrowRightIcon />
    </Button>
  </div>
</section>
