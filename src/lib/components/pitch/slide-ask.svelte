<script lang="ts">
  import { page } from '$app/state';
  import { reveal } from '#lib/attachments/reveal.js';
  import { brand } from '#lib/brand.js';
  import Mark from '#lib/components/mark.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import MailIcon from '@lucide/svelte/icons/mail';
  import SlideEyebrow from './slide-eyebrow.svelte';

  let { index }: { index: number } = $props();
</script>

<div class="flex min-h-full w-full flex-col">
  <!-- The opener's disc, mirrored: bottom right here, with the words at the top. -->
  <div
    class="pointer-events-none absolute -right-[12vw] -bottom-[16vw] size-[50vw] rounded-full bg-primary"
    aria-hidden="true"
  ></div>

  <div
    class="relative mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-6 py-10 sm:px-10 sm:py-12 lg:px-4"
  >
    <SlideEyebrow eyebrow="Next step" {index} tone="charcoal" />

    <div class="flex flex-1 flex-col justify-center gap-7">
      <h2
        {@attach reveal()}
        class="max-w-[13ch] font-display text-[clamp(2.4rem,6.4vw,5rem)] leading-[0.88] text-balance"
      >
        Let’s fill your tables with new faces, and keep them.
      </h2>

      <p {@attach reveal(100)} class="max-w-[46ch] text-lg leading-normal text-pretty text-card/70">
        We set everything up, run every campaign, and show you every signup and every use. The only
        thing that changes in your day is who walks back through the door.
      </p>

      <div {@attach reveal(180)} class="flex flex-wrap items-center gap-3">
        <!-- The one lit thing on the closer. -->
        <Button href="/demo" variant="cta" size="cta">
          Try the demo
          <ArrowRightIcon />
        </Button>
        <!-- The charcoal block's plain button: the address, quiet beside the lamp. -->
        <Button href="mailto:{brand.contactEmail}" variant="cta-charcoal" size="cta">
          <MailIcon data-icon="inline-start" />
          {brand.contactEmail}
        </Button>
      </div>

      <div {@attach reveal(260)} class="mt-4 flex flex-col gap-2 text-sm text-card/70">
        <a class="flex items-center gap-2.5 self-start font-display text-lg text-card" href="/">
          <Mark mono class="size-7 text-primary" />
          {brand.name}
        </a>
        <p>{brand.tagline} &middot; {page.url.host}</p>
      </div>
    </div>
  </div>
</div>
