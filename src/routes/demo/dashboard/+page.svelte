<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { STEPS_DONE } from '$lib/components/demo/steps';
  import Results from '$lib/components/dashboard/results.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { cn } from '$lib/utils';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import MegaphoneIcon from '@lucide/svelte/icons/megaphone';
  import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
  import LockIcon from '@lucide/svelte/icons/lock';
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

  // The real dashboard's tabs; the two the demo does not carry are marked
  // spans, not dead links.
  const tabs = [
    { label: 'Results', icon: TrendingUpIcon, here: true },
    { label: 'Campaigns', icon: MegaphoneIcon, here: false },
    { label: 'Settings', icon: SlidersHorizontalIcon, here: false }
  ];
</script>

<Seo
  title="Owner dashboard · demo"
  description="The read-only results dashboard a restaurant owner sees, seeded with sample data."
/>

<DemoStepper step={4} done={STEPS_DONE[data.progress]} />

<!-- The owner band of `dashboard/[slug]`, rebuilt rather than linked to. The
     demo has only this page, so the other two tabs are shown locked. -->
<header class="mx-auto w-full max-w-5xl px-4 pt-7">
  <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
    <BrandMark name={data.restaurantName} logoKey={null} size="band" tone="filled" />
    <!-- `basis-48`: on a phone the name keeps its line and the chip drops below it. -->
    <h1 class="min-w-0 flex-1 basis-48 truncate font-display text-3xl sm:text-4xl">
      {data.restaurantName}
    </h1>
    <!-- Charcoal, not the lamp: the results block below lights the one tile
         this screen is about, and a caveat is not that tile. -->
    <Badge variant="ink" size="sm" class="px-3 font-bold">Demo · sample figures</Badge>
  </div>

  <!-- Not a nav: the demo carries one of the three pages, so there is nowhere
       to go. It wraps rather than scrolls, which a row of spans cannot be focused to do. -->
  <div class="mt-6" aria-label="Dashboard sections" role="group">
    <div class="inline-flex flex-wrap gap-1 rounded-3xl bg-card p-1 shadow-hard">
      {#each tabs as { label, icon: Icon, here } (label)}
        <span
          class={cn(
            'flex items-center gap-2 rounded-xl px-4 py-2.5 text-small whitespace-nowrap',
            here ? 'bg-foreground font-bold text-background' : 'font-medium text-muted-foreground'
          )}
          aria-current={here ? 'page' : undefined}
        >
          <Icon class="size-4" aria-hidden="true" />
          {label}
          {#if !here}
            <LockIcon class="size-3" aria-hidden="true" />
            <span class="sr-only">(not in the demo)</span>
          {/if}
        </span>
      {/each}
    </div>
  </div>
</header>

<div class="mx-auto w-full max-w-5xl px-4 pt-8 pb-8 sm:pt-10 sm:pb-10">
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

  <Results stats={data.stats} activity={data.activity} />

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
