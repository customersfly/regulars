<script lang="ts">
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ProfileMock from './profile-mock.svelte';
  import ReportMock from './report-mock.svelte';
  import SiteMock from './site-mock.svelte';
</script>

<!--
  Who it is for, the promise and the one way out, beside the three things a
  practice gets: its site in a tinted panel, with the profile and the report as
  cards hung from the panel's lower edge. The panel's bottom padding is the room
  they hang into, so neither covers a line of the site. Narrow, there is room
  for one: the report is drawn again under "What you get".
-->
<section class="px-4 pt-8 pb-16 sm:px-6 sm:pb-20 lg:px-10 lg:pt-14">
  <div
    class="mx-auto grid w-full max-w-7xl items-center gap-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16"
  >
    <div class="flex flex-col items-start gap-6">
      <Badge variant="ground">
        <span class="size-1.5 rounded-full bg-primary-ink" aria-hidden="true"></span>
        For medical practices about to open
      </Badge>
      <h1
        class="text-[clamp(2.5rem,6vw,4.25rem)] leading-[1.05] font-semibold tracking-tight text-balance"
      >
        Open with your website already finished.
      </h1>
      <p class="max-w-[46ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        CustomersFly builds your practice’s website, keeps your Google profile and listings current,
        and sends you a report every month. You get on with opening.
      </p>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-4">
        <Button href="/contact" variant="cta" size="cta" class="rounded-full">
          Talk to us
          <ArrowRightIcon />
        </Button>
        <a
          class="font-semibold underline decoration-2 underline-offset-[5px] hover:decoration-primary"
          href="#how-it-works"
        >
          See how it works
        </a>
      </div>
    </div>

    <div class="relative mb-10 rounded-4xl bg-accent p-4 pb-36 sm:p-8 sm:pb-36">
      <SiteMock />
      <ProfileMock
        class="absolute -bottom-10 left-4 w-60 shadow-lg shadow-primary-foreground/10 sm:left-6 lg:-left-6"
      />
      <ReportMock
        class="absolute right-6 -bottom-4 w-44 shadow-lg shadow-primary-foreground/10 max-sm:hidden lg:-right-4"
      />
    </div>
  </div>
</section>
