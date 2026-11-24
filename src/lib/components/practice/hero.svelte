<script lang="ts">
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import { PRACTICE_LANDING } from '#lib/components/landing/sections.js';
  import PhoneMock from './phone-mock.svelte';
  import SiteMock from './site-mock.svelte';
</script>

<!--
  Where the drawing's panel is wide enough (a container query: its width
  depends on the column, not only the window) it holds the site in a browser
  with the phone view in front, hung past the panel's corner. The browser keeps
  that corner clear (`site-mock.svelte`), so the phone covers none of its text.
  Narrower, the phone view stands alone.
-->
<section class="px-4 pt-8 pb-16 sm:px-6 sm:pb-24 lg:px-10 lg:pt-14">
  <div
    class="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] xl:gap-16"
  >
    <div class="flex flex-col items-start gap-6">
      <h1
        class="text-[clamp(2.25rem,10.6vw,2.5rem)] font-heading sm:text-[clamp(2.5rem,4.8vw,4rem)]"
      >
        Open with your website already finished.
      </h1>
      <p class="max-w-[46ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        For medical practices that have just registered or are about to open. We build your website,
        keep your Google profile and listings current, and send you a report every month.
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-x-6 gap-y-4">
        <Button href={PRACTICE_LANDING.contact} variant="cta" size="cta" class="rounded-full">
          Talk to us
          <ArrowRightIcon />
        </Button>
        <a
          class="font-semibold underline decoration-primary decoration-2 underline-offset-[6px] hover:decoration-foreground"
          href="#how-it-works"
        >
          See how it works
        </a>
      </div>
    </div>

    <div class="@container flex flex-col gap-3">
      <div class="relative rounded-4xl bg-accent p-8">
        <SiteMock class="@max-[35rem]:hidden" />
        <PhoneMock
          class="mx-auto w-56 @[35rem]:absolute @[35rem]:right-0 @[35rem]:-bottom-14 @[35rem]:w-48 lg:@[35rem]:-right-4"
        />
      </div>
      <!-- The bottom padding is the room the phone hangs into. -->
      <p class="px-1 text-sm text-muted-foreground @[35rem]:pb-6">A sample practice.</p>
    </div>
  </div>
</section>
