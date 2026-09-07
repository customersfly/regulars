<script lang="ts">
  import TableIcon from '@lucide/svelte/icons/table';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();
  const who = $derived(prospect ?? GENERIC);

  /**
   * The owner dashboard as it actually is: four lifetime totals, each with the
   * change across the selected range underneath, then the charts. Nothing here
   * is a figure the real page does not carry — the mock showed a fifth tile
   * ("review requests sent") and a monthly summary once, and a mock that shows
   * a fifth tile is a mock that sells one.
   *
   * Same numbers as the landing page's `results.svelte`, deliberately: a
   * prospect who visits the site after the pitch should meet the same
   * restaurant. The dot on each tile is the chart-ramp slot its chart uses,
   * which is the only thing pairing a tile to a drawing on the real page too.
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

<SlideShell eyebrow="What you see" {index} layout="split">
  {#snippet title()}
    Four numbers.<br />No storytelling.
  {/snippet}
  {#snippet lede()}
    Every figure on your dashboard was measured — a signup that happened, a link somebody tapped, a
    review that appeared. A click counts once, the first time that guest taps their own link.
  {/snippet}
  {#snippet aside()}
    <ul class="flex flex-col gap-3 text-muted-foreground">
      <li class="flex items-start gap-3">
        <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
        <span>One range control — 7, 30 or 90 days — scopes everything below the tiles</span>
      </li>
      <li class="flex items-start gap-3">
        <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
        <span
          >Every chart has a <span class="font-medium text-foreground">View as table</span> twin</span
        >
      </li>
      <li class="flex items-start gap-3">
        <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
        <!-- True of an online-ordering restaurant, which is who this deck is
             pitched to. A counter restaurant's staff glance at a countdown on
             the guest's phone (decisions.md §50) — still no hardware. -->
        <span>No POS connection, no new hardware, nothing for your staff to do</span>
      </li>
    </ul>
    <!-- The absence is the argument; it is also the sentence that keeps the
         deck honest about what the dashboard will never show. -->
    <p class="mt-7 border-t border-primary-ink/25 pt-5 text-base leading-relaxed text-pretty">
      There is no revenue figure anywhere in it. The order is placed on your own site and we never
      see it — <span class="text-primary-ink">a modelled number is not a measured one</span>, so the
      click is where we stop.
    </p>
  {/snippet}

  <!-- dashboard mock -->
  <div class="relative" aria-hidden="true">
    <div class="absolute -inset-8 rounded-[3rem] bg-primary/10 blur-3xl"></div>
    <div class="relative rounded-3xl border bg-card p-5 shadow-xl shadow-foreground/8 sm:p-6">
      <div class="flex items-center justify-between gap-4">
        <div>
          <p class="text-sm font-semibold">{who.name}</p>
          <p class="text-xs text-muted-foreground">Results</p>
        </div>
        <div class="flex items-center gap-1 rounded-full bg-muted p-1">
          {#each ranges as range (range)}
            <span
              class={[
                'rounded-full px-2.5 py-1 text-[0.65rem] font-medium',
                range === '30 days' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
              ]}
            >
              {range}
            </span>
          {/each}
        </div>
      </div>

      <div class="mt-5 grid grid-cols-2 gap-3">
        {#each tiles as { label, value, delta, dot } (label)}
          <div class="rounded-2xl border bg-background/70 p-4">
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

      <div class="mt-3 rounded-2xl border bg-background/70 p-4">
        <div class="flex items-baseline justify-between gap-3">
          <p class="text-xs text-muted-foreground">Link clicks, by the day the first tap landed</p>
          <span
            class="flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6rem] text-muted-foreground"
          >
            <TableIcon class="size-2.5" />
            View as table
          </span>
        </div>
        <div class="mt-3 flex h-20 items-end gap-1">
          {#each days as value, i (i)}
            <div
              class={['flex-1 rounded-t-sm', i >= days.length - 5 ? 'bg-chart-2' : 'bg-chart-2/40']}
              style="height: {Math.max((value / peak) * 100, 3)}%"
            ></div>
          {/each}
        </div>
        <p class="mt-2 text-[0.6rem] text-muted-foreground">Last 30 days &middot; by day</p>
      </div>
    </div>
  </div>
</SlideShell>
