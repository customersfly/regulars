<script lang="ts">
  import StatTile from '$lib/components/dashboard/stat-tile.svelte';
  import Bullet from './bullet.svelte';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();
  const who = $derived(prospect ?? GENERIC);

  // The owner dashboard's own tiles with sample figures: nothing here is a kind of
  // number the real page does not carry. Fixed series, so the server and the
  // client draw the same thing.
  const tiles = [
    {
      label: 'Total VIP signups',
      value: '128',
      sub: '+18 in the last 30 days',
      spark: [1, 0, 2, 1, 3, 2, 1, 4, 2, 3, 5, 2, 4, 3, 6, 3, 5, 4, 7, 4],
      lit: true
    },
    {
      label: 'Link clicks',
      value: '61',
      sub: '+9 in the last 30 days',
      spark: [0, 1, 0, 1, 2, 1, 0, 2, 1, 3],
      color: 'var(--chart-2)'
    },
    {
      label: 'Click-through rate',
      value: '48%',
      sub: '61 of 128 welcome offers sent',
      meter: 0.48,
      color: 'var(--chart-3)'
    },
    {
      label: 'Google reviews',
      value: '112',
      sub: '+25 since we started',
      spark: [87, 89, 92, 95, 97, 100, 103, 106, 109, 112],
      sparkForm: 'line' as const,
      color: 'var(--chart-4)'
    }
  ];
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
      <Bullet>One range control (7, 30 or 90 days) scopes everything below the tiles</Bullet>
      <Bullet>
        Every chart has a <span class="font-bold text-foreground">View as table</span> twin
      </Bullet>
      <Bullet>No POS connection, no new hardware, nothing for your staff to do</Bullet>
      <Bullet>
        No revenue figure: the order is placed on your own site and we never see it, so the click is
        where we stop
      </Bullet>
    </ul>
  {/snippet}

  <div class="flex flex-col gap-3">
    <div>
      <p class="font-bold">{who.name}</p>
      <p class="text-xs text-muted-foreground">Results · last 30 days</p>
    </div>
    <div class="grid gap-3 sm:grid-cols-2">
      {#each tiles as tile (tile.label)}
        <StatTile {...tile} />
      {/each}
    </div>
  </div>
</SlideShell>
