<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';

  let guests = $state(300); // first-time guests per month
  let avgCheck = $state(35);
  let signupPct = $state(25); // % of first-timers who join the VIP club

  // The one assumption the visitor does not set: the share of joined guests
  // who tap their link and order again in a month. Source: kept below the 48%
  // click-through the sample dashboard shows. A return rate, not a redemption
  // rate; this slide is the one place allowed to model a dollar figure.
  const returnRate = 0.4;

  const signups = $derived(Math.round(guests * (signupPct / 100)));
  const returns = $derived(Math.round(signups * returnRate));
  const monthly = $derived(returns * avgCheck);
  const yearly = $derived(monthly * 12);

  const usd = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });

  const inputClass =
    'min-h-12 w-24 rounded-xl border-2 border-card bg-card px-3 text-sm tabular-nums focus-visible:border-ring focus-visible:outline-none';

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="Your numbers" {index}>
  {#snippet title()}
    What could this earn you?
  {/snippet}

  <div class="grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
    <!-- inputs -->
    <!-- The sliders run charcoal: the result card is the one lit thing here. -->
    <div use:reveal={160} class="flex flex-col gap-7">
      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="text-sm font-medium" for="roi-guests">First-time guests per month</label>
          <input
            id="roi-guests"
            type="number"
            min="50"
            max="2000"
            bind:value={guests}
            class={inputClass}
          />
        </div>
        <input
          type="range"
          min="50"
          max="2000"
          step="10"
          bind:value={guests}
          aria-label="First-time guests per month"
          class="mt-3 w-full accent-foreground"
        />
      </div>

      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="text-sm font-medium" for="roi-check">Average check</label>
          <input
            id="roi-check"
            type="number"
            min="10"
            max="150"
            bind:value={avgCheck}
            class={inputClass}
          />
        </div>
        <input
          type="range"
          min="10"
          max="150"
          bind:value={avgCheck}
          aria-label="Average check in dollars"
          class="mt-3 w-full accent-foreground"
        />
      </div>

      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="text-sm font-medium" for="roi-signup">Guests who join the VIP club</label>
          <div class="flex items-center gap-1.5">
            <input
              id="roi-signup"
              type="number"
              min="5"
              max="50"
              bind:value={signupPct}
              class={inputClass}
            />
            <span class="text-sm text-muted-foreground">%</span>
          </div>
        </div>
        <input
          type="range"
          min="5"
          max="50"
          bind:value={signupPct}
          aria-label="Percentage of guests who join the VIP club"
          class="mt-3 w-full accent-foreground"
        />
      </div>
    </div>

    <!-- live result -->
    <!-- The one lit thing on this slide: the figure the slide is about. Amber
         carries charcoal text and nothing else, so every line inside is
         `text-primary-foreground`, not a grey. -->
    <div use:reveal={240} class="rounded-[2rem] bg-primary p-7 text-primary-foreground sm:p-9">
      <div class="flex flex-wrap items-baseline justify-between gap-3">
        <p class="text-sm">Added revenue from returning guests</p>
        <span class="text-xs font-bold tracking-[0.18em] uppercase">Sales model</span>
      </div>
      <p class="mt-3 font-display text-[clamp(3rem,7.5vw,5.5rem)] leading-[0.85]">
        &approx; {usd.format(monthly)}
        <span class="font-sans text-lg font-normal">/ month</span>
      </p>
      <p class="mt-5 text-lg leading-[1.5] text-pretty">
        {usd.format(yearly)} a year, from
        <span class="font-bold">{signups}</span> VIP signups and
        <span class="font-bold">{returns}</span> extra return visits a month.
      </p>
      <p class="mt-6 border-t border-primary-foreground/25 pt-4 text-sm leading-[1.5]">
        Your numbers, and the stated assumption that 40% of the guests who join tap their link and
        order again. This is a sales model, not a report: the product itself carries no revenue
        figure, because the order is placed on your site and we never see it. What your dashboard
        reports is the clicks.
      </p>
    </div>
  </div>
</SlideShell>
