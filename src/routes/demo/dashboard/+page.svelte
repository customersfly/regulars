<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { STEPS_DONE } from '$lib/components/demo/steps';
  import Results from '$lib/components/dashboard/results.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import UserCheckIcon from '@lucide/svelte/icons/user-check';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let counted = $derived.by(() => {
    const { clickedAt, redeemedAt } = data.visitor ?? {};
    if (clickedAt && redeemedAt) return 'Your signup, your link click and your in-store redemption';
    if (clickedAt) return 'Your signup and your link click';
    if (redeemedAt) return 'Your signup and your in-store redemption';
    return 'Your signup';
  });
</script>

<Seo
  title="Owner dashboard · demo"
  description="The read-only results dashboard a restaurant owner sees, seeded with sample data."
/>

<DemoStepper step={4} done={STEPS_DONE[data.progress]} />

<!-- The owner band of `dashboard/[slug]`, without its tabs: the demo has only this page. -->
<header class="mx-auto w-full max-w-5xl px-4 pt-7">
  <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
    <BrandMark name={data.restaurantName} logoKey={null} size="band" tone="filled" />
    <h1 class="min-w-0 truncate font-display text-3xl sm:text-4xl">{data.restaurantName}</h1>
    <Badge variant="ground">Demo · sample figures</Badge>
  </div>
</header>

<div class="mx-auto w-full max-w-5xl px-4 pt-7 pb-8 sm:pb-10">
  {#if data.visitor}
    <Alert.Root>
      <UserCheckIcon />
      <Alert.Title>You are in these numbers</Alert.Title>
      <Alert.Description>
        {counted} are counted below, on top of six months of sample data.
        {#if !data.visitor.clickedAt && !data.visitor.redeemedAt}
          Use your gift, online or in store, and its tile moves too.
        {/if}
      </Alert.Description>
    </Alert.Root>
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
    <div class="mt-1 flex flex-wrap items-center justify-center gap-3">
      <Button href="/#how-it-works" variant="cta-charcoal" size="cta">
        See how it works for yours
        <ArrowRightIcon />
      </Button>
      <Button href={signupPath(data.demoSlug)} variant="cta-outline" size="cta">
        Replay as another guest
      </Button>
    </div>
  </div>
</div>
