<script lang="ts">
  import { reveal } from '#lib/actions/reveal.js';
  import Logo from '#lib/assets/logo.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import SlideEyebrow from './slide-eyebrow.svelte';
  import type { SlideProps } from './slides';

  // /pitch?for=<slug> names a profile from prospects.ts; anything else — a name
  // typed on the spot, /pitch?for=Corner+Pizza — is shown exactly as it arrived.
  let { prospect = null, preparedFor = null, index = 1 }: SlideProps = $props();
  const badge = $derived(prospect?.name ?? preparedFor);

  // Read once, not per render, so the server's string and the client's match.
  const month = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
    new Date()
  );
</script>

<div class="flex min-h-full w-full flex-col">
  <!-- The disc: one flat amber circle, top right, with nothing set over it. The
       headline column below stops well short of it. -->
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
        use:reveal
        class="flex items-center gap-3 self-start font-display text-[1.8rem] leading-none"
        href="/restaurants"
      >
        <Logo class="size-10 text-primary" />
        CustomersFly
      </a>

      <h1
        use:reveal={120}
        class="max-w-[12ch] font-display text-[clamp(2.4rem,6.9vw,5.5rem)] leading-[0.88] text-balance"
      >
        Get new guests through the door, and back again.
      </h1>

      <p use:reveal={200} class="max-w-2xl text-lg leading-[1.5] text-pretty text-card/70">
        The done-for-you system for independent restaurants: an exclusive offer wherever new people
        already stand, a gift that brings them back, and the Google reviews that win your block. We
        run all of it, and show you every signup and every click it produced.
      </p>

      {#if badge}
        <!-- A cream chip with the lamp's disc: the disc is the only amber beside the big one. -->
        <div use:reveal={280}>
          <Badge variant="plain" lit>Prepared for {badge}</Badge>
        </div>
      {/if}
    </div>
  </div>
</div>
