<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import WelcomeText from './welcome-text.svelte';
</script>

<!--
  The charcoal block with one flat amber disc. From `xl` the welcome text sits
  on the disc, which is why its captions take the lamp's own ink there; the
  headline is sized so its first line, "Turn first-time" (never broken at the
  hyphen), stops short of the disc's edge. Below `xl` the column beside the disc
  is too narrow for that line, so the hero says one thing: the disc stays a corner, the headline starts
  below it, and the welcome text is shown in step two of the loop instead, where
  it is what that step is about. Nothing is blurred, tinted or lifted.
-->
<section class="px-4 pb-10 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto flex w-full max-w-7xl flex-col justify-end gap-8 overflow-hidden rounded-[2rem] bg-foreground px-6 py-10 text-background sm:px-10 sm:py-14 lg:min-h-[40rem] lg:px-16 lg:py-18"
  >
    <!-- Narrow, the disc is a corner the headline starts below; wide, it is the
         surface the welcome text sits on. Either way no line runs across its edge. -->
    <div
      class="pointer-events-none absolute -top-20 -right-20 size-48 rounded-full bg-primary sm:-top-24 sm:-right-24 sm:size-64 xl:-top-40 xl:-right-32 xl:size-[38rem]"
      aria-hidden="true"
    ></div>

    <WelcomeText class="absolute top-24 right-18 hidden text-primary-foreground xl:flex" />

    <h1
      class="relative mt-24 max-w-3xl font-display text-[clamp(2.75rem,8.5vw,6.5rem)] leading-[0.88] text-balance sm:mt-32 xl:mt-0 xl:text-[5.5rem]"
    >
      <!-- A non-breaking hyphen: "first-" alone at a line end reads as a typo. -->
      Turn first‑time guests into regulars.
    </h1>

    <div class="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end lg:gap-12">
      <p class="max-w-[34ch] text-lg leading-relaxed text-pretty opacity-85 sm:text-xl">
        A card on the table collects the guest. An offer by email and text brings them back. One
        tracked link shows you who tapped it.
      </p>

      <div class="flex shrink-0 flex-wrap items-center gap-4">
        <Button href="/contact" variant="cta" size="cta">
          Talk to us
          <ArrowRightIcon />
        </Button>
        <a
          class="px-2 font-display text-[1.0625rem] underline decoration-2 underline-offset-[5px] hover:decoration-primary"
          href="#how-it-works">See the loop</a
        >
      </div>
    </div>
  </div>
</section>
