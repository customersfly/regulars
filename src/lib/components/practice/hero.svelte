<script lang="ts">
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import PhoneMock from './phone-mock.svelte';
  import SiteMock from './site-mock.svelte';
</script>

<!--
  The promise, who it is for and the one way out, beside the thing itself: the
  practice's site, finished. From `sm` it is the site in a browser with its
  phone view standing in front, hung past the panel's lower edge; narrow, a
  browser would be too small to read, so the phone view stands alone.
-->
<section class="px-4 pt-8 pb-16 sm:px-6 sm:pb-24 lg:px-10 lg:pt-14">
  <div
    class="mx-auto grid w-full max-w-7xl items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16"
  >
    <div class="flex flex-col items-start gap-6">
      <h1
        class="text-[clamp(2.5rem,6vw,4.25rem)] leading-[1.05] font-semibold tracking-tight text-balance"
      >
        Open with your website already finished.
      </h1>
      <p class="max-w-[46ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        For medical practices that have just registered or are about to open. We build your website,
        keep your Google profile and listings current, and send you a report every month.
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-x-6 gap-y-4">
        <Button href="/contact" variant="cta" size="cta" class="rounded-full">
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

    <div class="relative rounded-4xl bg-accent p-8 sm:mb-14 lg:p-10">
      <SiteMock class="max-sm:hidden" />
      <PhoneMock
        class="mx-auto w-56 shadow-xl shadow-primary-foreground/15 sm:absolute sm:right-12 sm:-bottom-14 sm:w-48 lg:right-14"
      />
    </div>
  </div>
</section>
