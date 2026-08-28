<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  let guests = $state(300); // first-time guests per month
  let avgCheck = $state(35);
  let signupPct = $state(25); // % of first-timers who join the VIP club

  // Stated assumption, kept below the landing page's 48% sample click-through rate
  const redemptionRate = 0.4;

  const signups = $derived(Math.round(guests * (signupPct / 100)));
  const returns = $derived(Math.round(signups * redemptionRate));
  const monthly = $derived(returns * avgCheck);
  const yearly = $derived(monthly * 12);

  const usd = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });

  const inputClass =
    'h-9 w-24 rounded-lg border bg-card px-3 text-sm tabular-nums focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';
</script>

<div class="mx-auto w-full max-w-6xl px-6 py-16">
  <div class="max-w-2xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      Your numbers
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      What could this earn you?
    </h2>
  </div>

  <div class="mt-10 grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
    <!-- inputs -->
    <div use:reveal={160} class="flex flex-col gap-7">
      <div>
        <div class="flex items-center justify-between gap-4">
          <label class="font-medium" for="roi-guests">First-time guests per month</label>
          <input id="roi-guests" type="number" min="50" max="2000" bind:value={guests} class={inputClass} />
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
          <input id="roi-check" type="number" min="10" max="150" bind:value={avgCheck} class={inputClass} />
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
            <input id="roi-signup" type="number" min="5" max="50" bind:value={signupPct} class={inputClass} />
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
        <p class="text-sm text-muted-foreground">Added revenue from returning guests</p>
        <p class="mt-2 font-display text-[clamp(2.6rem,6vw,4.2rem)] leading-none font-semibold tracking-tight text-primary-ink">
          &approx; {usd.format(monthly)}
          <span class="text-xl text-muted-foreground">/ month</span>
        </p>
        <p class="mt-3 text-lg text-muted-foreground">
          {usd.format(yearly)} a year — from
          <span class="font-semibold text-foreground">{signups}</span> VIP signups and
          <span class="font-semibold text-foreground">{returns}</span> extra return visits a month.
        </p>
        <p class="mt-6 border-t pt-4 text-sm leading-relaxed text-muted-foreground">
          An estimate from your numbers and the assumption that 40% of signups use their offer —
          not a guarantee, and a model rather than a report. Your dashboard reports the clicks on
          your ordering links, and repeat guests keep coming back after the first return.
        </p>
      </div>
    </div>
  </div>
</div>
