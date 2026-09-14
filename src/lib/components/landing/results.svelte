<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import TableIcon from '@lucide/svelte/icons/table';

  /**
   * The owner dashboard, drawn the way it actually is for an online-ordering
   * restaurant (the fictional one here is online-only; a restaurant with an
   * in-store door gets a fifth tile, decisions.md §50): four lifetime totals,
   * each with the change across the selected range beneath it, then the charts.
   * Nothing here is a number the real page does not carry — a mock that shows a
   * fifth tile is a mock that sells one.
   *
   * The dot on each tile is the chart-ramp slot its chart uses, which is the
   * only thing pairing a tile with the drawing under it on the real page too.
   */
  const tiles = [
    {
      label: 'Total VIP signups',
      value: '128',
      delta: '+18 in the last 30 days',
      dot: 'bg-chart-1'
    },
    { label: 'Link clicks', value: '61', delta: '+9 in the last 30 days', dot: 'bg-chart-2' },
    {
      label: 'Click-through rate',
      value: '48%',
      delta: '61 of 128 welcome offers sent',
      dot: 'bg-chart-3'
    },
    { label: 'Google reviews', value: '112', delta: '+25 since we started', dot: 'bg-chart-4' }
  ];

  const ranges = ['7 days', '30 days', '90 days'];

  // Thirty local days of first clicks. Fixed values, so the drawing is the same
  // on the server as it is after hydration.
  const days = [
    1, 0, 2, 1, 3, 2, 1, 4, 2, 3, 5, 2, 4, 3, 6, 3, 5, 4, 7, 4, 6, 5, 8, 6, 5, 9, 7, 6, 9, 8
  ];
  const peak = Math.max(...days);
</script>

<!-- `dark` forces the espresso palette for this band in both themes -->
<section
  id="results"
  class="dark relative scroll-mt-24 overflow-hidden bg-background py-24 text-foreground sm:py-32"
>
  <div class="mx-auto w-full max-w-6xl px-6">
    <div class="grid items-center gap-16 lg:grid-cols-[0.9fr_1.1fr]">
      <div class="max-w-xl">
        <h2
          use:reveal={80}
          class="font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
        >
          A few numbers.<br />No storytelling.
        </h2>
        <!-- "A few", not "four": a restaurant with an in-store door gets a fifth
             tile. And the figures beside this are a sample restaurant's, so the
             copy promises what a real dashboard counts, not that these were
             counted. -->
        <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
          Your dashboard is deliberately short. Everything on it is something that happened — a
          signup, a link somebody tapped, a gift shown to staff, a review that appeared — and each
          one is a lifetime total with the change across the range you picked underneath it.
        </p>
        <ul use:reveal={240} class="mt-8 flex flex-col gap-3 text-muted-foreground">
          <li class="flex items-start gap-3">
            <span class="mt-2 size-1.5 shrink-0 rounded-full bg-primary"></span>
            One range control — 7, 30 or 90 days — scopes everything below the tiles
          </li>
          <li class="flex items-start gap-3">
            <span class="mt-2 size-1.5 shrink-0 rounded-full bg-primary"></span>
            A click counts once, the first time a guest taps their own link
          </li>
          <li class="flex items-start gap-3">
            <span class="mt-2 size-1.5 shrink-0 rounded-full bg-primary"></span>
            <span>
              Every chart has a <span class="font-medium text-foreground">View as table</span> twin, so
              no figure is reachable only by hovering
            </span>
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
          <div class="flex items-center justify-between gap-4">
            <div>
              <p class="text-sm font-semibold">Trattoria Sole</p>
              <p class="text-xs text-muted-foreground">Results &middot; sample restaurant</p>
            </div>
            <div class="flex items-center gap-1 rounded-full bg-background/60 p-1">
              {#each ranges as range (range)}
                <span
                  class={[
                    'rounded-full px-2.5 py-1 text-[0.65rem] font-medium',
                    range === '30 days'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground'
                  ]}
                >
                  {range}
                </span>
              {/each}
            </div>
          </div>

          <div class="mt-5 grid grid-cols-2 gap-3">
            {#each tiles as { label, value, delta, dot } (label)}
              <div class="rounded-2xl border bg-background/60 p-4">
                <div class="flex items-center gap-1.5">
                  <span class={['size-1.5 rounded-full', dot]}></span>
                  <p class="text-xs text-muted-foreground">{label}</p>
                </div>
                <p class="mt-1.5 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                  {value}
                </p>
                <p class="mt-1 text-[0.65rem] leading-snug text-muted-foreground">{delta}</p>
              </div>
            {/each}
          </div>

          <div class="mt-3 rounded-2xl border bg-background/60 p-4">
            <div class="flex items-baseline justify-between gap-3">
              <p class="text-xs text-muted-foreground">
                Link clicks, by the day the first tap landed
              </p>
              <span
                class="flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6rem] text-muted-foreground"
              >
                <TableIcon class="size-2.5" />
                View as table
              </span>
            </div>
            <div class="mt-3 flex h-24 items-end gap-1">
              {#each days as value, i (i)}
                <div
                  class={[
                    'flex-1 rounded-t-sm',
                    i >= days.length - 5 ? 'bg-chart-2' : 'bg-chart-2/40'
                  ]}
                  style="height: {Math.max((value / peak) * 100, 3)}%"
                ></div>
              {/each}
            </div>
            <p class="mt-2 text-[0.6rem] text-muted-foreground">Last 30 days &middot; by day</p>
          </div>
        </div>
      </div>
    </div>

    <!-- The absence is the argument, so it gets the size of one. -->
    <figure
      use:reveal
      class="mt-20 border-t border-primary/25 pt-10 sm:mt-24 lg:grid lg:grid-cols-[0.9fr_1.1fr] lg:gap-16"
    >
      <p class="text-sm font-semibold tracking-[0.2em] text-primary uppercase">
        What is missing, on purpose
      </p>
      <blockquote
        class="mt-4 font-display text-[clamp(1.6rem,3.4vw,2.5rem)] leading-[1.18] font-semibold tracking-tight text-balance lg:mt-0"
      >
        There is no revenue figure anywhere in this product. The order is placed on your site, and
        we never see it — <span class="text-primary">a modelled number is not a measured one</span>,
        so the click is where we stop.
      </blockquote>
    </figure>
  </div>
</section>
