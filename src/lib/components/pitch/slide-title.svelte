<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';
  import { brand } from '#lib/brand.js';
  import Mark from '#lib/components/mark.svelte';
  import SlideEyebrow from './slide-eyebrow.svelte';

  let { index }: { index: number } = $props();

  // Read once, so the server's string and the client's match.
  const month = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
    new Date(),
  );
</script>

<div class="flex min-h-full w-full flex-col">
  <!-- One flat amber disc, top right, with nothing set over it. -->
  <div
    class="pointer-events-none absolute -top-[15vw] -right-[12vw] size-[54vw] rounded-full bg-primary"
    aria-hidden="true"
  ></div>

  <div
    class="relative mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-6 py-10 sm:px-10 sm:py-12 lg:px-4"
  >
    <!-- The date in the eyebrow: the wordmark below already says whose deck this is. -->
    <SlideEyebrow eyebrow={month} {index} tone="charcoal" />

    <div class="mt-auto flex flex-col gap-8">
      <a
        {@attach reveal()}
        class="flex items-center gap-3 self-start font-display text-[1.8rem] leading-none"
        href="/"
      >
        <Mark mono class="size-10 text-primary" />
        {brand.name}
      </a>

      <h1
        {@attach reveal(120)}
        class="max-w-[12ch] font-display text-[clamp(2.4rem,6.9vw,5.5rem)] leading-[0.88] text-balance"
      >
        Get new guests through the door, and back again.
      </h1>

      <p {@attach reveal(200)} class="max-w-2xl text-lg leading-normal text-pretty text-card/70">
        Guest retention for independent restaurants: an offer wherever new people already stand, a
        gift that brings them back, and the Google reviews that win your block. We set it up and run
        it, and show you every signup and every use it produced.
      </p>
    </div>
  </div>
</div>
