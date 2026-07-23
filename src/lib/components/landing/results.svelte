<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import StarIcon from '@lucide/svelte/icons/star';

  const metrics = [
    { label: 'New VIP members', value: '128', delta: '+18% this month' },
    { label: 'Offers redeemed', value: '61', delta: '47% redemption rate' },
    { label: 'Repeat visits', value: '54', delta: 'confirmed at the table' },
    { label: 'Revenue influenced', value: '$4,890', delta: '$3,240 recorded + $1,650 estimated' }
  ];

  // Weekly signups for the mock bar chart
  const weeks = [34, 41, 38, 52, 47, 61, 58, 72, 66, 81, 88, 96];
  const max = Math.max(...weeks);
</script>

<!-- `dark` forces the espresso palette for this band in both themes -->
<section
  id="results"
  class="dark scroll-mt-24 overflow-hidden bg-background py-24 text-foreground sm:py-32"
>
  <div class="mx-auto grid w-full max-w-6xl items-center gap-16 px-6 lg:grid-cols-[0.9fr_1.1fr]">
    <div class="max-w-xl">
      <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary uppercase">
        Owner dashboard
      </p>
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        Proof, not promises.
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        Every signup, offer, redemption, and dollar — live on one dashboard, with a monthly summary
        in your inbox. Recorded revenue is measured at the till; estimated revenue is clearly
        labeled, never blended in.
      </p>
      <ul use:reveal={240} class="mt-8 flex flex-col gap-3 text-muted-foreground">
        <li class="flex items-center gap-3">
          <span class="size-1.5 rounded-full bg-primary"></span>
          Signups, redemptions, and repeat visits — timestamped
        </li>
        <li class="flex items-center gap-3">
          <span class="size-1.5 rounded-full bg-primary"></span>
          Recorded vs. estimated revenue, always labeled apart
        </li>
        <li class="flex items-center gap-3">
          <span class="size-1.5 rounded-full bg-primary"></span>
          Review requests sent and net new Google reviews
        </li>
      </ul>
      <a
        use:reveal={320}
        href="/demo"
        class="group mt-8 inline-flex items-center gap-2 font-medium text-primary"
      >
        See it live in the demo
        <ArrowRightIcon class="size-4 transition-transform group-hover:translate-x-1" />
      </a>
    </div>

    <!-- dashboard mock -->
    <div use:reveal={200} class="relative" aria-hidden="true">
      <div class="absolute -inset-8 rounded-[3rem] bg-primary/10 blur-3xl"></div>
      <div class="relative rounded-3xl border bg-card p-5 shadow-2xl shadow-black/40 sm:p-6">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-semibold">Trattoria Sole</p>
            <p class="text-xs text-muted-foreground">Last 90 days</p>
          </div>
          <Badge variant="secondary" class="gap-1.5 rounded-full">
            <TrendingUpIcon class="size-3" />
            Growing
          </Badge>
        </div>

        <div class="mt-5 grid grid-cols-2 gap-3">
          {#each metrics as { label, value, delta } (label)}
            <div class="rounded-2xl border bg-background/60 p-4">
              <p class="text-xs text-muted-foreground">{label}</p>
              <p class="mt-1.5 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                {value}
              </p>
              <p class="mt-1 text-[0.65rem] leading-snug text-muted-foreground">{delta}</p>
            </div>
          {/each}
        </div>

        <div class="mt-3 rounded-2xl border bg-background/60 p-4">
          <div class="flex items-baseline justify-between">
            <p class="text-xs text-muted-foreground">VIP signups per week</p>
            <p class="text-[0.65rem] text-muted-foreground">12 weeks</p>
          </div>
          <div class="mt-3 flex h-20 items-end gap-1.5">
            {#each weeks as v, i (i)}
              <div
                class={[
                  'flex-1 rounded-t-sm',
                  i >= weeks.length - 3 ? 'bg-primary' : 'bg-primary/35'
                ]}
                style="height: {(v / max) * 100}%"
              ></div>
            {/each}
          </div>
        </div>

        <div class="mt-3 flex items-center justify-between rounded-2xl border bg-background/60 p-4">
          <div class="flex items-center gap-2.5">
            <div
              class="flex size-8 items-center justify-center rounded-full bg-primary/15 text-primary"
            >
              <StarIcon class="size-4" />
            </div>
            <p class="text-sm">Google reviews</p>
          </div>
          <p class="text-sm text-muted-foreground">
            87 <span class="mx-1 text-muted-foreground/50">&rarr;</span>
            <span class="font-semibold text-foreground">112</span>
            <span class="ml-1.5 text-primary">+25 net new</span>
          </p>
        </div>
      </div>
    </div>
  </div>
</section>
