<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';

  let guests = $state(300); // first-time guests per month
  let avgCheck = $state(35);
  let signupPct = $state(25); // % of first-timers who join the VIP club

  /**
   * The one assumption the visitor does not set, stated rather than hidden: of
   * the guests who join, this share tap their ordering link and order again in
   * a month. Kept below the 48% click-through the sample dashboard shows.
   *
   * It is a *return* rate, not a redemption rate. For an online-ordering
   * restaurant nothing is redeemed anywhere — the promo code is honoured by
   * the restaurant's own checkout and we never see the order (docs/decisions.md,
   * the tracked-links pivot); a counter restaurant records a redemption on the
   * guest's own phone (§50), which is still a tap and not a sale. This slide is
   * the one place in the product allowed to model a dollar figure, and only
   * because it says on its face that it is a model.
   */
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
    'h-9 w-24 rounded-lg border bg-card px-3 text-sm tabular-nums focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="Your numbers" {index}>
  {#snippet title()}
    What could this earn you?
  {/snippet}

  <div class="grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
    <!-- inputs -->
    <div use:reveal={160} class="flex flex-col gap-7">
      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="font-medium" for="roi-guests">First-time guests per month</label>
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
          class="mt-3 w-full accent-primary-ink"
        />
      </div>

      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="font-medium" for="roi-check">Average check</label>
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
          class="mt-3 w-full accent-primary-ink"
        />
      </div>

      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="font-medium" for="roi-signup">Guests who join the VIP club</label>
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
          class="mt-3 w-full accent-primary-ink"
        />
      </div>
    </div>

    <!-- live result -->
    <div use:reveal={240} class="relative">
      <div class="absolute -inset-6 rounded-[3rem] bg-primary/10 blur-3xl" aria-hidden="true"></div>
      <div class="relative rounded-3xl border bg-card p-7 shadow-xl shadow-foreground/8 sm:p-9">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm text-muted-foreground">Added revenue from returning guests</p>
          <span
            class="rounded-full border border-primary-ink/40 px-2.5 py-0.5 text-[0.7rem] font-semibold tracking-wide text-primary-ink uppercase"
          >
            Sales model
          </span>
        </div>
        <p
          class="mt-3 font-display text-[clamp(3rem,7.5vw,5.5rem)] leading-[0.85] font-semibold tracking-tight text-primary-ink"
        >
          &approx; {usd.format(monthly)}
          <span class="font-sans text-lg font-normal text-muted-foreground">/ month</span>
        </p>
        <p class="mt-5 text-lg leading-relaxed text-pretty text-muted-foreground">
          {usd.format(yearly)} a year — from
          <span class="font-semibold text-foreground">{signups}</span> VIP signups and
          <span class="font-semibold text-foreground">{returns}</span> extra return visits a month.
        </p>
        <p class="mt-6 border-t pt-4 text-sm leading-relaxed text-muted-foreground">
          Your numbers, and the stated assumption that 40% of the guests who join tap their link and
          order again. This is a sales model, not a report: the product itself carries no revenue
          figure, because the order is placed on your site and we never see it. What your dashboard
          reports is the clicks.
        </p>
      </div>
    </div>
  </div>
</SlideShell>
