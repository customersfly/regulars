<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui';
  import { formatCount, formatPercent } from '#lib/format.js';
  import { redeemsInStore, redeemsOnline, USE_WORDING } from '#lib/redemption.js';
  import { changeAfterFrame, changeSentence } from '#lib/dashboard/change.js';
  import {
    bucketSum,
    buildBuckets,
    DEFAULT_RANGE,
    flowDelta,
    rangeFor,
    RANGES,
    type DayPoint,
    type RangeKey,
  } from '#lib/dashboard/series.js';
  import { sourceRows } from '#lib/dashboard/sources.js';
  import type { ActivityItem, DashboardStats } from '#lib/dashboard/stats.js';
  import Segmented from '#lib/components/segmented.svelte';
  import StatTile from '#lib/components/stat-tile.svelte';
  import ActivityList from './activity-list.svelte';
  import ReviewsCard from './reviews-card.svelte';
  import SourcesCard from './sources-card.svelte';
  import TrendCard from './trend-card.svelte';

  /**
   * The Results view, shared by the owner dashboard and the demo: plain data in, nothing
   * fetched. Each headline says its own frame ("all time"); everything else follows the range,
   * which runs no query since every day of the longest window is already here. The count tiles
   * are tabs for the one chart under them.
   */
  let {
    stats,
    activity,
    range: rangeKey = $bindable(DEFAULT_RANGE),
    rangeInBand = false,
  }: {
    stats: DashboardStats;
    activity: readonly ActivityItem[];
    /** The selected range; bound by a page whose band carries the control. */
    range?: RangeKey;
    /** The band shows the range control from `sm:`, so this one is for phones only. */
    rangeInBand?: boolean;
  } = $props();

  // No series takes `--chart-1`, which in dark mode is the lamp: the lit tile stays the one lamp.
  const COLORS = {
    signups: 'var(--chart-2)',
    clicks: 'var(--chart-4)',
    redemptions: 'var(--chart-5)',
  };

  let range = $derived(rangeFor(rangeKey));
  let buckets = $derived(buildBuckets(stats.today, range));
  let wording = $derived(USE_WORDING[stats.redemption]);

  type FlowKey = keyof typeof COLORS;
  interface FlowCopy {
    label: string;
    seriesLabel: string;
    emptyTitle: string;
    emptyDescription: string;
    sub?: string;
  }

  // One tile per door the restaurant has.
  let flows = $derived.by(() => {
    const flow = (key: FlowKey, points: DayPoint[], all: number, copy: FlowCopy) => {
      const series = bucketSum(points, buckets);
      return { key, all, delta: flowDelta(points, stats.today, range), buckets: series, ...copy };
    };
    const { history } = stats;
    return [
      flow('signups', history.signups, stats.signups, {
        label: 'VIP signups',
        seriesLabel: 'Signups',
        emptyTitle: 'No signups yet',
        emptyDescription: 'Guests appear here as soon as the first one scans your table card.',
      }),
      ...(redeemsOnline(stats.redemption)
        ? [
            flow('clicks', history.clicks, stats.clicked, {
              label: 'Welcome offer clicks',
              seriesLabel: 'Clicks',
              emptyTitle: 'No link clicks yet',
              emptyDescription:
                'Clicks appear here as soon as a VIP uses the ordering link in their welcome message.',
              // A call is a click; this says how many picked up the phone.
              sub: stats.called > 0 ? `${formatCount(stats.called)} by phone` : undefined,
            }),
          ]
        : []),
      ...(redeemsInStore(stats.redemption)
        ? [
            flow('redemptions', history.redemptions, stats.redeemed, {
              label: 'In-store redemptions',
              seriesLabel: 'Redemptions',
              emptyTitle: 'No in-store redemptions yet',
              emptyDescription:
                'Redemptions appear here as soon as a VIP shows their welcome gift to staff.',
            }),
          ]
        : []),
    ];
  });

  let selected = $state<FlowKey>('signups');
  // A series this restaurant lacks falls back to the first, so one tab is always selected.
  let shown = $derived(flows.find((f) => f.key === selected) ?? flows[0]);
  let sources = $derived(sourceRows(stats.sources, stats.today, range));
</script>

<!-- On a phone the tiles leave their change out, so the chart's caption says it. -->
{#snippet caption()}
  Last {range.label}<span class="sm:hidden">: {changeAfterFrame(shown.delta, range)}</span>
{/snippet}

<!-- The band's rail names this page; the heading keeps the outline whole. -->
<h2 class="sr-only">Results</h2>
<p class="sr-only" role="status">Showing the last {range.label}</p>

<!-- Charcoal, never the lamp: the lamp on this screen is the signups tile. -->
<div class={['flex justify-end', rangeInBand && 'sm:hidden']}>
  <Segmented
    options={RANGES}
    bind:value={rangeKey}
    label="Time range"
    fill
    class="max-sm:w-full sm:w-auto"
  />
</div>

<TabsPrimitive.Root
  bind:value={() => shown.key, (key) => (selected = key as FlowKey)}
  class={['flex flex-col gap-4', rangeInBand ? 'mt-4 sm:mt-0' : 'mt-4']}
>
  <!-- Four tiles at most, one lit. The tablist is a subgrid, so the rate tile (not a tab) takes
       the cell a third tab leaves on a phone. -->
  <div
    class={[
      'grid grid-cols-2 gap-3 sm:gap-4',
      flows.length === 3 ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
    ]}
  >
    <TabsPrimitive.List
      aria-label="Figures to chart"
      class={[
        'col-span-2 grid grid-cols-subgrid',
        flows.length === 3 &&
          'col-start-1 row-span-2 row-start-1 grid-rows-subgrid lg:col-span-3 lg:row-span-1',
      ]}
    >
      {#each flows as flow (flow.key)}
        <StatTile
          paired
          tab={flow.key}
          label={flow.label}
          value={formatCount(flow.all)}
          frame="all time"
          change={changeSentence(flow.delta, range)}
          sub={flow.sub}
          spark={flow.buckets.map((b) => b.value)}
          color={COLORS[flow.key]}
          lit={flow.key === 'signups'}
        />
      {/each}
    </TabsPrimitive.List>

    <StatTile
      paired
      label={wording.rateLabel}
      value={stats.rate === null ? '' : formatPercent(stats.rate)}
      frame="all time"
      empty={stats.rate === null ? 'No rate yet' : undefined}
      sub={
        stats.rate === null
          ? 'No welcome offers sent yet'
          : `${formatCount(stats.used)} of ${formatCount(stats.issued)} welcome offers ${wording.counted}`
      }
      meter={stats.rate}
      color="var(--foreground)"
      class={
        flows.length === 3
          ? 'col-start-2 row-start-2 lg:col-start-4 lg:row-start-1'
          : 'col-span-2 lg:col-span-1'
      }
    />
  </div>

  <!-- Stretched: the chart grows to the activity list's height, so the two bottoms meet. -->
  <div class="grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
    {#each flows as flow (flow.key)}
      <TabsPrimitive.Content value={flow.key} tabindex={-1} class="min-w-0">
        {#if flow.key === shown.key}
          <TrendCard
            title="{flow.label} by {range.grain}"
            description={caption}
            form="bar"
            buckets={flow.buckets}
            grain={range.grain}
            color={COLORS[flow.key]}
            seriesLabel={flow.seriesLabel}
            empty={flow.all === 0}
            emptyTitle={flow.emptyTitle}
            emptyDescription={flow.emptyDescription}
            fill
          />
        {/if}
      </TabsPrimitive.Content>
    {/each}
    <ActivityList items={activity} />
  </div>
</TabsPrimitive.Root>

<div
  class={[
    'mt-4 grid gap-4 lg:items-start',
    sources.length > 0 && 'lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]',
  ]}
>
  <ReviewsCard {stats} {range} />
  {#if sources.length > 0}
    <SourcesCard rows={sources} rangeLabel={range.label} />
  {/if}
</div>
