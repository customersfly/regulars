<script lang="ts">
  import { signupPath } from '#lib/guest-links.js';
  import Seo from '#lib/components/seo.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import { STEPS_DONE } from '#lib/components/demo/steps.js';
  import Results from '#lib/components/dashboard/results.svelte';
  import Segmented from '#lib/components/dashboard/segmented.svelte';
  import RestaurantBand, { type RailTab } from '#lib/components/restaurant-band.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { DEFAULT_RANGE, RANGES, type RangeKey } from '#lib/dashboard/series.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let counted = $derived.by(() => {
    const { clickedAt, redeemedAt } = data.visitor ?? {};
    if (clickedAt && redeemedAt)
      return 'Your signup, your link click and your in-store redemption are all counted below, on top of six months of sample data.';
    if (clickedAt)
      return 'Your signup and your link click are both counted below, on top of six months of sample data.';
    if (redeemedAt)
      return 'Your signup and your in-store redemption are both counted below, on top of six months of sample data.';
    return 'Your signup is counted below. Use your gift, online or in store, and its tile moves too.';
  });

  // The real dashboard's rail; the two pages the demo does not carry are
  // locked text, not dead links.
  const tabs: RailTab[] = [
    { href: '/demo/dashboard', label: 'Results', current: true },
    { href: '#campaigns', label: 'Campaigns', current: false, locked: true },
    { href: '#settings', label: 'Settings', current: false, locked: true }
  ];

  // The band carries the range control from `sm:`, as on the owner's own page.
  let range = $state<RangeKey>(DEFAULT_RANGE);
</script>

<Seo
  title="Owner dashboard · demo"
  description="The read-only results dashboard a restaurant owner sees, seeded with sample data."
  noindex
/>

<DemoStepper step={4} done={STEPS_DONE[data.progress]} />

<!-- The owner band of `dashboard/[slug]`, the same component. The demo has
     only this page, so the other two tabs are shown locked. -->
<div class="mx-auto w-full max-w-6xl px-4 pt-7 sm:px-6">
  <RestaurantBand
    restaurant={data.restaurant}
    status="demo"
    {tabs}
    railLabel="Dashboard sections"
    aside={rangeControl}
  />
</div>

{#snippet rangeControl()}
  <Segmented options={RANGES} bind:value={range} label="Time range" />
{/snippet}

<div class="mx-auto w-full max-w-6xl px-4 pt-8 pb-8 sm:px-6 sm:pt-10 sm:pb-10">
  {#if data.visitor}
    <div class="rounded-3xl bg-card p-5 shadow-hard">
      <p class="text-sm leading-relaxed text-pretty">
        <span class="font-bold">You are in these numbers.</span>
        {counted}
      </p>
    </div>
  {:else}
    <p class="max-w-prose text-sm text-muted-foreground">
      Sample data for a fictional restaurant. Walk the
      <a href="/demo" class="font-medium text-foreground underline underline-offset-4">
        guest side first
      </a>
      and your own signup and click appear here too.
    </p>
  {/if}

  <Results stats={data.stats} activity={data.activity} bind:range rangeInBand />

  <div class="mt-12 flex flex-col items-center gap-4 border-t-2 border-border pt-12 text-center">
    <h2 class="font-display text-[clamp(1.8rem,4vw,2.6rem)] text-balance">
      Card on the table, number on the screen.
    </h2>
    <p class="max-w-lg text-sm leading-relaxed text-pretty text-muted-foreground">
      Signup, welcome offer, reminder, the tap, the review request, and the numbers underneath.
      CustomersFly sets it up and runs it for your restaurant. You serve the food.
    </p>
    <!-- The end of the walkthrough is the start of a conversation. Charcoal:
         the lit results tile above is this screen's lamp. -->
    <div
      class="mt-1 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center"
    >
      <!-- Full width on a phone, where the label may take two lines at 320px. -->
      <Button
        href="/contact"
        variant="cta-charcoal"
        size="cta"
        class="max-sm:h-auto max-sm:min-h-13 max-sm:py-3 max-sm:whitespace-normal"
      >
        Talk to us about your restaurant
        <ArrowRightIcon />
      </Button>
      <Button href={signupPath(data.demoSlug)} variant="cta-outline" size="cta">
        Replay as another guest
      </Button>
    </div>
  </div>
</div>
