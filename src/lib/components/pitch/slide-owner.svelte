<script lang="ts">
  import { Badge } from '#lib/components/ui/badge/index.js';
  import SlideShell from './slide-shell.svelte';
  import { SAMPLE } from './sample.js';

  let { index }: { index: number } = $props();

  /**
   * The owner dashboard as it is: no figure here is a kind the real page does not carry, and
   * none is money. The signups tile is lit, the number this slide is about and its only amber.
   */
  // Fixed values, so the drawing is the same on the server as after hydration.
  const days = [
    0, 1, 0, 0, 1, 1, 0, 1, 0, 2, 1, 0, 1, 1, 0, 2, 1, 1, 0, 2, 1, 1, 2, 0, 2, 1, 3, 1, 2, 3,
  ];
  const peak = Math.max(...days);
  // Summed from the bars, so the tile and the chart under it agree.
  const recent = days.reduce((sum, value) => sum + value, 0);

  const tiles = [
    { label: 'VIP signups', value: '128', delta: '52 in the last 30 days', lit: true },
    {
      label: 'Welcome offer clicks',
      value: '61',
      delta: `${recent} in the last 30 days`,
      lit: false,
    },
    {
      label: 'Click-through rate',
      value: '48%',
      delta: '61 of 128 welcome offers clicked',
      lit: false,
    },
    { label: 'Google reviews', value: '112', delta: 'Started at 87', lit: false },
  ];

  const ranges = ['7 days', '30 days', '90 days'];
</script>

<SlideShell
  eyebrow="What you see"
  {index}
  layout="split"
  points={[
    'One range control (7, 30 or 90 days) scopes everything below the tiles',
    'Every chart can be read as a table',
    'No POS connection, no new hardware, nothing for your staff to do',
  ]}
>
  {#snippet title()}
    Four numbers.<br />No storytelling.
  {/snippet}
  {#snippet lede()}
    Every figure on your dashboard was measured: a signup that happened, a gift somebody used, a
    review that appeared. A use counts once, the first time that guest taps their link or shows
    their gift.
  {/snippet}
  {#snippet aside()}
    <p class="mt-6 rounded-2xl bg-card p-4 leading-normal text-pretty shadow-hard">
      There is no revenue figure anywhere in it. The order is placed on your own site and we never
      see it. A modelled number is not a measured one, so the use is where we stop.
    </p>
  {/snippet}

  <!-- A picture of the dashboard, so a screen reader hears this line instead. -->
  <p class="sr-only">A sample dashboard, with made-up figures.</p>
  <div class="flex flex-col gap-3" aria-hidden="true">
    <div class="flex items-center justify-between gap-4">
      <div>
        <p class="font-bold">{SAMPLE.name}</p>
        <p class="flex items-center gap-2 text-xs text-muted-foreground">
          Results
          <Badge variant="ground" size="sm">Sample figures</Badge>
        </p>
      </div>
      <!-- The current range is a charcoal pill, not a second lamp. -->
      <div class="flex items-center gap-1 rounded-xl bg-card p-1 shadow-hard">
        {#each ranges as range (range)}
          <span
            class={[
              'rounded-lg px-2.5 py-1 text-[0.65rem] font-bold',
              range === '30 days' ? 'bg-foreground text-card' : 'text-muted-foreground',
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
            lit ? 'bg-primary text-primary-foreground' : 'bg-card shadow-hard',
          ]}
        >
          <p class={['text-caption', !lit && 'text-muted-foreground']}>{label}</p>
          <p class="font-display text-[clamp(1.75rem,3vw,2.75rem)] leading-[0.9]">{value}</p>
          <p class={['text-xs leading-snug', !lit && 'text-muted-foreground']}>{delta}</p>
        </div>
      {/each}
    </div>

    <div class="rounded-3xl bg-card p-5 shadow-hard">
      <p class="text-xs text-muted-foreground">Welcome offer clicks by day</p>
      <div class="mt-3 flex h-20 items-end gap-1">
        {#each days as value, i (i)}
          <div
            class="flex-1 rounded-sm bg-foreground"
            style:height="{Math.max((value / peak) * 100, 4)}%"
          ></div>
        {/each}
      </div>
      <p class="mt-2 text-[0.6rem] text-muted-foreground">Last 30 days</p>
    </div>
  </div>
</SlideShell>
