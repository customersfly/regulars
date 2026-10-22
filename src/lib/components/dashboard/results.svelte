<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui';
  import { formatCount, formatPercent } from '#lib/format.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import ActivityCard from './activity-card.svelte';
  import Segmented from './segmented.svelte';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import { changeAfterFrame } from './change';
  import { SERIES } from './series-colors';
  import {
    bucketSum,
    buildBuckets,
    DEFAULT_RANGE,
    flowDelta,
    rangeFor,
    RANGES,
    type Bucket,
    type RangeKey
  } from '#lib/dashboard/series.js';
  import { reviewChartState } from '#lib/dashboard/review-chart.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { USE_WORDING, redeemsInStore, redeemsOnline } from '#lib/redemption.js';
  import type { ActivityItem } from '#lib/dashboard/activity.js';
  import type { DashboardStats } from '#lib/dashboard/stats.js';

  /**
   * The results block of the owner dashboard and the demo. Each headline number
   * says its own frame ("all time"); everything else follows the range, which
   * runs no query: every day of the longest window is already here.
   *
   * The flow tiles are tabs for the one chart under them, so a series is drawn
   * once, not once per tile and again in a card of its own.
   */
  let {
    stats,
    activity,
    range: rangeKey = $bindable(DEFAULT_RANGE),
    rangeInBand = false
  }: {
    stats: DashboardStats;
    activity: readonly ActivityItem[];
    /** The selected range; bound by a page whose band carries the control. */
    range?: RangeKey;
    /** The band shows the range control from `sm:`, so this one is for phones only. */
    rangeInBand?: boolean;
  } = $props();

  let range = $derived(rangeFor(rangeKey));
  let buckets = $derived(buildBuckets(stats.today, range));
  const total = (series: readonly Bucket[]) => series.reduce((sum, b) => sum + b.value, 0);

  // Pinned to the restaurant's zone: unpinned, an instant renders in the reader's zone.
  let day = $derived(
    zonedDateFormat(stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  let history = $derived(stats.history);

  // One tile per door the restaurant has; the rate and its words are the use rule's.
  let wording = $derived(USE_WORDING[stats.redemption]);
  let engagement = $derived(wording.engagement);

  type FlowKey = 'signups' | 'clicks' | 'redemptions';
  let flows = $derived.by(() => {
    const flow = (
      key: FlowKey,
      points: typeof history.signups,
      all: number,
      copy: {
        label: string;
        chart: string;
        seriesLabel: string;
        emptyTitle: string;
        emptyDescription: string;
        /** A line under the figure, where the tile has more to say ("3 by phone"). */
        sub?: string;
      }
    ) => {
      const series = bucketSum(points, buckets);
      return {
        key,
        all,
        delta: flowDelta(points, stats.today, range),
        buckets: series,
        // Sparklines come from the same buckets as the chart, so the two shapes cannot disagree.
        spark: series.map((b) => b.value),
        color: SERIES[key],
        ...copy
      };
    };
    return [
      flow('signups', history.signups, stats.signups, {
        label: 'VIP signups',
        chart: 'Signups',
        seriesLabel: 'Signups',
        emptyTitle: 'No signups yet',
        emptyDescription: 'Guests appear here as soon as the first one scans your table card.'
      }),
      ...(redeemsOnline(stats.redemption)
        ? [
            flow('clicks', history.clicks, stats.clicked, {
              label: 'Welcome offer clicks',
              chart: 'Welcome offer clicks',
              seriesLabel: 'Clicks',
              emptyTitle: 'No link clicks yet',
              emptyDescription:
                'Clicks appear here as soon as a VIP uses the ordering link in their welcome message.',
              // A call is a click; the split says how many picked up the phone.
              sub: stats.called > 0 ? `${formatCount(stats.called)} by phone` : undefined
            })
          ]
        : []),
      ...(redeemsInStore(stats.redemption)
        ? [
            flow('redemptions', history.redemptions, stats.redeemed, {
              label: 'In-store redemptions',
              chart: 'In-store redemptions',
              seriesLabel: 'Redemptions',
              emptyTitle: 'No in-store redemptions yet',
              emptyDescription:
                'Redemptions appear here as soon as a VIP shows their welcome gift to staff.'
            })
          ]
        : [])
    ];
  });

  let selected = $state<FlowKey>('signups');
  // A series this restaurant lacks (the page is reused when switching restaurants)
  // falls back to the first, and the tabs follow `shown`, so one is always selected.
  let shown = $derived(flows.find((f) => f.key === selected) ?? flows[0]);

  // New reviews accumulated across the window, not the running total; `reviewChartState` decides.
  let reviewState = $derived(
    reviewChartState({
      today: stats.today,
      range,
      points: history.reviews,
      baseline: history.reviewBaseline,
      hasReadings: stats.reviews !== null
    })
  );

  let reviewChart = $derived.by(() => {
    switch (reviewState.kind) {
      case 'chart':
        return { buckets: reviewState.buckets, emptyTitle: '', emptyDescription: '' };
      case 'baseline-only':
        return {
          buckets: [],
          emptyTitle: `Not enough history for ${range.days} days yet`,
          emptyDescription: stats.reviews
            ? `Counting since ${day.format(new Date(stats.reviews.since))}. Try a shorter range, or check back as the record builds up.`
            : ''
        };
      case 'no-change':
        return {
          buckets: [],
          emptyTitle: `No new reviews in the last ${range.days} days`,
          emptyDescription: stats.reviews
            ? `You’re holding at ${formatCount(stats.reviews.current)}. A review request follows a day or two after a guest ${engagement}.`
            : ''
        };
      default:
        return {
          buckets: [],
          emptyTitle: 'No review counts yet',
          emptyDescription: stats.hasPlaceId
            ? 'We’ll start counting your Google reviews within a day.'
            : 'Ask CustomersFly to connect your Google listing and we’ll track your reviews here.'
        };
    }
  });

  // Summed with the same buckets as the signups tile. "Used" is by the day the guest joined.
  let sourceRows = $derived(
    stats.sources.map((source) => {
      const signups = total(bucketSum(source.signups, buckets));
      const used = total(bucketSum(source.used, buckets));
      return {
        key: source.id ?? 'direct',
        name: source.name,
        retired: source.retired,
        signups,
        used,
        rate: signups > 0 ? used / signups : null
      };
    })
  );
</script>

<!-- The chart names its frame; on a phone, where the tiles leave their change
     out to keep four figures above the fold, it says the change too. -->
{#snippet caption()}
  Last {range.label}<span class="sm:hidden">: {changeAfterFrame(shown.delta, range)}</span>
{/snippet}

<!-- The band's rail names this page; the heading keeps the outline whole. -->
<h2 class="sr-only">Results</h2>
<!-- Every figure below changes with the range, so the change is said. -->
<p class="sr-only" role="status">Showing the last {range.label}</p>

<!-- The lamp on this screen belongs to the signups tile, not the range. -->
<div class={['mt-6 flex justify-end sm:mt-7', rangeInBand && 'sm:hidden']}>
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
  class={['flex flex-col gap-4', rangeInBand ? 'mt-4 sm:mt-7' : 'mt-4']}
>
  <!-- Four tiles at most, exactly one lit: the number this page is about. The
       tablist is a subgrid, so the rate tile (not a tab) takes the cell a
       third tab leaves on a phone. -->
  <div
    class={[
      'grid grid-cols-2 gap-3 sm:gap-4',
      flows.length === 3 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
    ]}
  >
    <TabsPrimitive.List
      aria-label="Figures to chart"
      class={[
        'col-span-2 grid grid-cols-subgrid',
        flows.length === 3 &&
          'col-start-1 row-span-2 row-start-1 grid-rows-subgrid lg:col-span-3 lg:row-span-1'
      ]}
    >
      {#each flows as flow (flow.key)}
        <StatTile
          paired
          tab={flow.key}
          label={flow.label}
          value={formatCount(flow.all)}
          frame="all time"
          delta={flow.delta}
          {range}
          sub={flow.sub}
          spark={flow.spark}
          color={flow.color}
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
      sub={stats.rate === null
        ? 'No welcome offers sent yet'
        : `${formatCount(stats.used)} of ${formatCount(stats.issued)} welcome offers ${wording.counted}`}
      meter={stats.rate}
      color={SERIES.rate}
      class={flows.length === 3
        ? 'col-start-2 row-start-2 lg:col-start-4 lg:row-start-1'
        : 'col-span-2 lg:col-span-1'}
    />
  </div>

  <!-- The chosen figure's shape, beside what just happened. -->
  <!-- Stretched: the chart grows to the activity list's height, so the two bottoms meet. -->
  <div class="grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
    {#each flows as flow (flow.key)}
      <TabsPrimitive.Content value={flow.key} tabindex={-1} class="min-w-0">
        {#if flow.key === shown.key}
          <TrendCard
            title="{flow.chart} by {range.grain}"
            description={caption}
            form="bar"
            buckets={flow.buckets}
            grain={range.grain}
            color={flow.color}
            seriesLabel={flow.seriesLabel}
            empty={flow.all === 0}
            emptyTitle={flow.emptyTitle}
            emptyDescription={flow.emptyDescription}
            fill
          />
        {/if}
      </TabsPrimitive.Content>
    {/each}

    <ActivityCard items={activity} />
  </div>
</TabsPrimitive.Root>

<div
  class={[
    'mt-4 grid gap-4 lg:items-start',
    sourceRows.length > 0 && 'lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]'
  ]}
>
  <TrendCard
    title="New Google reviews"
    description="Gained in the last {range.label}"
    form="area"
    buckets={reviewChart.buckets}
    grain={range.grain}
    color={SERIES.reviews}
    seriesLabel="New reviews"
    emptyTitle={reviewChart.emptyTitle}
    emptyDescription={reviewChart.emptyDescription}
  >
    {#snippet footer()}
      {#if stats.reviews}
        <p class="text-xs text-muted-foreground tabular-nums">
          {formatCount(stats.reviews.current)} total &middot; started at {formatCount(
            stats.reviews.start
          )}{#if stats.reviews.rating !== null}&nbsp;&middot; {stats.reviews.rating} average{/if}
          &middot; as of {day.format(new Date(stats.reviews.updatedAt))}
        </p>
      {/if}
    {/snippet}
  </TrendCard>

  {#if sourceRows.length > 0}
    <!-- A table, not a chart: the chart ramp is one hue and cannot carry a series per partner. -->
    <Card.Root class="gap-3">
      <Card.Header>
        <Card.Title level={3}>Signups by source</Card.Title>
        <Card.Description class="leading-relaxed text-pretty">
          Guests who joined in the last {range.label}, by where they scanned the code, and how many
          have used their welcome gift since.
        </Card.Description>
      </Card.Header>
      <Card.Content class="overflow-x-auto">
        <Table.Root>
          <Table.Header class="[&_tr]:border-muted">
            <Table.Row>
              <Table.Head class="py-2.5 pr-3 pl-0">Source</Table.Head>
              <Table.Head class="px-3 py-2.5 text-end">Signups</Table.Head>
              <Table.Head class="px-3 py-2.5 text-end">Used</Table.Head>
              <Table.Head class="py-2.5 pr-0 pl-3 text-end">Rate</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each sourceRows as row (row.key)}
              <Table.Row class="border-muted hover:bg-transparent">
                <Table.Head
                  scope="row"
                  class="py-2.5 pr-3 pl-0 text-sm font-normal whitespace-normal text-foreground"
                >
                  {row.name}
                  {#if row.retired}
                    <Badge variant="muted" size="sm" class="ms-1.5 align-middle">Retired</Badge>
                  {/if}
                </Table.Head>
                <Table.Cell class="px-3 py-2.5 text-end align-middle tabular-nums"
                  >{formatCount(row.signups)}</Table.Cell
                >
                <Table.Cell class="px-3 py-2.5 text-end align-middle tabular-nums"
                  >{formatCount(row.used)}</Table.Cell
                >
                <Table.Cell class="py-2.5 pr-0 pl-3 text-end align-middle tabular-nums">
                  {#if row.rate === null}
                    <span class="text-muted-foreground">Not yet</span>
                  {:else}
                    {formatPercent(row.rate)}
                  {/if}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </Card.Content>
    </Card.Root>
  {/if}
</div>
