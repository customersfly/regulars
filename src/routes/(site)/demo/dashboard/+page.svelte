<script lang="ts">
  import { RANGES, DEFAULT_RANGE, type RangeKey } from '#lib/dashboard/series.js';
  import { listAnd } from '#lib/format.js';
  import Seo from '#lib/components/seo.svelte';
  import RestaurantBand from '#lib/components/restaurant-band.svelte';
  import type { RailTab } from '#lib/components/tab-rail.svelte';
  import Segmented from '#lib/components/segmented.svelte';
  import Results from '#lib/components/dashboard/results.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import LeadForm from '#lib/components/demo/lead-form.svelte';
  import StartOver from '#lib/components/demo/start-over.svelte';
  import { STEPS_DONE } from '#lib/components/demo/steps.js';

  let { data } = $props();

  // The owner's rail; the two pages the demo does not carry are locked text, not dead links.
  const tabs: RailTab[] = [
    { href: '/demo/dashboard', label: 'Results', current: true },
    { href: '#campaigns', label: 'Campaigns', current: false, locked: true },
    { href: '#settings', label: 'Settings', current: false, locked: true },
  ];

  let range = $state<RangeKey>(DEFAULT_RANGE);

  let counted = $derived.by(() => {
    const v = data.visitor;
    if (!v) return null;
    const doors = [v.clicked && 'link tap', v.redeemed && 'in-store redemption'].filter(
      (door) => typeof door === 'string',
    );
    return doors.length
      ? `Your ${listAnd(['signup', ...doors])} are counted below, on top of months of sample history. Find them in recent activity.`
      : 'Your signup is counted below, on top of months of sample history. Use your gift, online or in store, and its tile moves too.';
  });
</script>

<Seo
  title="Owner’s dashboard · demo"
  description="The results a restaurant owner sees, on sample history with the visitor’s own visit added."
  noindex
/>

<DemoStepper current="dashboard" done={STEPS_DONE[data.progress]} token={data.token} />

<div class="mx-auto w-full max-w-6xl px-4 pt-7 sm:px-6">
  <RestaurantBand
    name={data.restaurant.name}
    logoKey={data.restaurant.logoKey}
    status="demo"
    {tabs}
    railLabel="Dashboard sections"
    aside={rangeControl}
  />
</div>

{#snippet rangeControl()}
  <!-- Charcoal, never the lamp: the lamp on this screen is the signups tile. -->
  <Segmented options={RANGES} bind:value={range} label="Time range" />
{/snippet}

<div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-14 sm:px-6 sm:pt-7 sm:pb-20">
  {#if counted}
    <p class="rounded-3xl bg-card p-5 text-small leading-relaxed text-pretty shadow-hard">
      <span class="font-bold">You’re in these numbers.</span>
      {counted}
    </p>
  {:else}
    <p class="max-w-prose text-small text-pretty text-muted-foreground">
      Sample history for a made-up restaurant.
      <a href="/demo" class="font-medium text-foreground underline underline-offset-4">
        Walk the guest side first
      </a>
      and your own signup and tap land here too.
    </p>
  {/if}

  <div>
    <Results stats={data.stats} activity={data.activity} bind:range rangeInBand />
  </div>

  <div class="mt-6">
    <LeadForm prefill={data.visitor?.prefill ?? null} />
  </div>

  {#if data.visitor}
    <div class="flex flex-wrap items-center justify-between gap-3 text-small text-muted-foreground">
      <p>Want to see it from the start again?</p>
      <StartOver class="text-foreground" />
    </div>
  {/if}
</div>
