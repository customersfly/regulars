<script lang="ts">
  import TableIcon from '@lucide/svelte/icons/table';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();
  const who = $derived(prospect ?? GENERIC);

  /**
   * The owner dashboard as it actually is: nothing here is a figure the real page
   * does not carry. Same numbers as the landing page's `results.svelte`, so a
   * prospect who visits the site after the pitch meets the same restaurant.
   *
   * `lit` marks the signups tile, the number this slide is about and the only
   * amber on it. The dashboard's own `stat-tile` lights exactly one the same way.
   */
  const tiles = [
    {
      label: 'Total VIP signups',
      value: '128',
      delta: '+18 in the last 30 days',
      lit: true
    },
    { label: 'Link clicks', value: '61', delta: '+9 in the last 30 days', lit: false },
    {
      label: 'Click-through rate',
      value: '48%',
      delta: '61 of 128 welcome offers sent',
      lit: false
    },
    { label: 'Google reviews', value: '112', delta: '+25 since we started', lit: false }
  ];

  const ranges = ['7 days', '30 days', '90 days'];

  // Fixed values, so the drawing is the same on the server as after hydration.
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
    Every figure on your dashboard was measured: a signup that happened, a link somebody tapped, a
    review that appeared. A click counts once, the first time that guest taps their own link.
  {/snippet}
  {#snippet aside()}
    <ul class="flex flex-col gap-3 text-muted-foreground">
      <li class="flex items-start gap-3">
        <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground"></span>
        <span>One range control (7, 30 or 90 days) scopes everything below the tiles</span>
      </li>
      <li class="flex items-start gap-3">
        <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground"></span>
        <span>
          Every chart has a <span class="font-bold text-foreground">View as table</span> twin
        </span>
      </li>
      <li class="flex items-start gap-3">
        <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground"></span>
        <span>No POS connection, no new hardware, nothing for your staff to do</span>
      </li>
    </ul>
    <p class="mt-6 rounded-2xl bg-card p-4 leading-[1.5] text-pretty shadow-hard">
      There is no revenue figure anywhere in it. The order is placed on your own site and we never
      see it. A modelled number is not a measured one, so the click is where we stop.
    </p>
  {/snippet}

  <!-- dashboard mock -->
  <div class="flex flex-col gap-3" aria-hidden="true">
    <div class="flex items-center justify-between gap-4">
      <div>
        <p class="font-bold">{who.name}</p>
        <p class="text-xs text-muted-foreground">Results</p>
      </div>
      <!-- The segmented range control: the current item is a charcoal pill, not
           a second lamp. The lit tile below is the only amber on the slide. -->
      <div class="flex items-center gap-1 rounded-xl bg-card p-1 shadow-hard">
        {#each ranges as range (range)}
          <span
            class={[
              'rounded-lg px-2.5 py-1 text-[0.65rem] font-bold',
              range === '30 days' ? 'bg-foreground text-card' : 'text-muted-foreground'
            ]}
          >
            {range}
          </span>
        {/each}
      </div>
    </div>

    <div class="grid grid-cols-2 gap-3">
      {#each tiles as { label, value, delta, lit } (label)}
        <div
          class={[
            'flex flex-col gap-1.5 rounded-3xl p-5',
            lit ? 'bg-primary text-primary-foreground' : 'bg-card shadow-hard'
          ]}
        >
          <p class={['text-[0.8125rem]', !lit && 'text-muted-foreground']}>{label}</p>
          <p class="font-display text-[clamp(1.75rem,3vw,2.75rem)] leading-[0.9]">{value}</p>
          <p class={['text-xs leading-snug', !lit && 'text-muted-foreground']}>{delta}</p>
        </div>
      {/each}
    </div>

    <div class="rounded-3xl bg-card p-5 shadow-hard">
      <div class="flex items-baseline justify-between gap-3">
        <p class="text-xs text-muted-foreground">Link clicks, by the day the first tap landed</p>
        <span
          class="flex shrink-0 items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[0.6rem] text-muted-foreground"
        >
          <TableIcon class="size-2.5" />
          View as table
        </span>
      </div>
      <div class="mt-3 flex h-20 items-end gap-1">
        {#each days as value, i (i)}
          <div
            class="flex-1 rounded-sm bg-foreground"
            style="height: {Math.max((value / peak) * 100, 4)}%"
          ></div>
        {/each}
      </div>
      <p class="mt-2 text-[0.6rem] text-muted-foreground">Last 30 days &middot; by day</p>
    </div>
  </div>
</SlideShell>
