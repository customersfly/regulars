<script lang="ts">
  import { brand } from '#lib/brand.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import WelcomeText from './welcome-text.svelte';
</script>

<!-- From `lg` the welcome text sits on the disc, so its captions take the lamp's ink. Between `lg`
     and `xl` the headline scales with the window, so its first line stops short of the disc. -->
<section class="px-4 pb-10 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto flex w-full max-w-7xl flex-col justify-end gap-8 overflow-hidden rounded-4xl bg-foreground px-6 py-10 text-background sm:px-10 sm:py-14 lg:min-h-[40rem] lg:px-16 lg:py-18"
  >
    <div
      class="pointer-events-none absolute -top-20 -right-20 size-48 rounded-full bg-primary sm:-top-24 sm:-right-24 sm:size-64 lg:-top-48 lg:-right-40 lg:size-[38rem] xl:-top-40 xl:-right-32"
      aria-hidden="true"
    ></div>

    <WelcomeText class="absolute top-24 right-18 hidden text-primary-foreground lg:flex" />

    <h1
      class="relative mt-24 max-w-3xl font-display text-[clamp(2.75rem,8.5vw,6.5rem)] leading-[0.88] text-balance sm:mt-32 lg:mt-0 lg:text-[6vw] xl:text-[5.5rem]"
    >
      <!-- A non-breaking hyphen: "first-" alone at a line end reads as a typo. -->
      {brand.tagline.replaceAll('-', '\u2011')}
    </h1>

    <div class="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end lg:gap-12">
      <p class="max-w-[38ch] text-lg leading-relaxed text-pretty opacity-85 sm:text-xl">
        A QR code on the table signs the guest up. A welcome offer by email and text brings them
        back. The software is open source: take it, run it and make it yours.
      </p>

      <div class="flex shrink-0 flex-wrap items-center gap-4">
        <Button href="/demo" variant="cta" size="cta">
          Try the demo
          <ArrowRightIcon />
        </Button>
        <a
          class="px-2 font-display text-lede underline decoration-2 underline-offset-[5px] hover:decoration-primary"
          href={brand.repoUrl}
        >
          Get the source
        </a>
      </div>
    </div>
  </div>
</section>
