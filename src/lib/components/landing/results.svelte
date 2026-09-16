<script lang="ts">
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import TableIcon from '@lucide/svelte/icons/table';

  // The owner dashboard as it is for an online-only restaurant: four tiles
  // (an in-store door adds a fifth). Nothing here is a number the real page
  // does not carry. The dot is the chart-ramp slot its chart uses.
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

  // Fixed values, so the drawing is the same on the server as after hydration.
  const days = [
    1, 0, 2, 1, 3, 2, 1, 4, 2, 3, 5, 2, 4, 3, 6, 3, 5, 4, 7, 4, 6, 5, 8, 6, 5, 9, 7, 6, 9, 8
  ];
  const peak = Math.max(...days);
</script>

<!--
  A band in the page's own palette. It used to force the dark tokens in both
  themes, which dropped a black slab into the light page; a rule top and bottom
  and one step down to `secondary` mark it instead.

  The step is shallow because `--primary-ink` is measured against the page and
  the card, and this is a third surface under it: at `/40` the ink still reads
  4.67:1 here. In dark there is nothing below `--background` to step down to, so
  the band takes no tint at all (a step up would raise it to the card's own level
  and flatten the mock panel against it); the rules carry it there.
-->
<section
  id="results"
  class="relative scroll-mt-24 overflow-hidden border-y bg-secondary/40 py-24 sm:py-32 dark:bg-transparent"
>
  <div class="mx-auto w-full max-w-6xl px-6">
    <div class="grid items-center gap-16 lg:grid-cols-[0.9fr_1.1fr]">
      <div class="max-w-xl">
        <h2
          class="font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
        >
          A few numbers.<br />No storytelling.
        </h2>
        <!-- "A few", not "four": an in-store door adds a fifth tile. -->
        <p class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
          Everything on your dashboard is something that happened: a signup, a tap on a link, a gift
          shown to staff, a review that appeared. Each guest is counted once. Nothing is projected.
        </p>
        <a
          href="/demo"
          class="group mt-8 inline-flex items-center gap-2 font-medium text-primary-ink"
        >
          See it live in the demo
          <ArrowRightIcon class="size-4 transition-transform group-hover:translate-x-1" />
        </a>
      </div>

      <!-- dashboard mock -->
      <div class="relative" aria-hidden="true">
        <div class="relative rounded-3xl border bg-card p-5 shadow-2xl shadow-foreground/10 sm:p-6">
          <div class="flex items-center justify-between gap-4">
            <div>
              <p class="text-sm font-semibold">Trattoria Sole</p>
              <p class="text-xs text-muted-foreground">Results &middot; sample restaurant</p>
            </div>
            <div class="flex items-center gap-1 rounded-full bg-background p-1">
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
              <div class="rounded-2xl border bg-background p-4">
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

          <div class="mt-3 rounded-2xl border bg-background p-4">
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

    <figure class="mt-20 max-w-4xl border-t border-primary-ink/30 pt-10 sm:mt-24">
      <blockquote
        class="font-display text-[clamp(1.6rem,3.4vw,2.5rem)] leading-[1.18] font-semibold tracking-tight text-balance"
      >
        There is no revenue figure in this product. The order is placed on your site, and we never
        see it. <span class="text-primary-ink">A modelled number is not a measured one</span>, so
        the click is where we stop.
      </blockquote>
    </figure>
  </div>
</section>
