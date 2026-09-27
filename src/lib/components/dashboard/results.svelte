<script lang="ts">
  import { countOf, formatCount, formatPercent } from '$lib/format';
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import ActivityCard from './activity-card.svelte';
  import Segmented from './segmented.svelte';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import {
    bucketSum,
    buildBuckets,
    DEFAULT_RANGE,
    flowDelta,
    rangeFor,
    RANGES,
    type Bucket,
    type RangeKey
  } from '$lib/dashboard/series';
  import { reviewChartState } from '$lib/dashboard/review-chart';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { USE_WORDING, redeemsInStore, redeemsOnline } from '$lib/redemption';
  import type { ActivityItem } from '$lib/dashboard/activity';
  import type { DashboardStats } from '$lib/dashboard/stats';

  /**
   * The results block of the owner dashboard and the demo. The tiles' big
   * numbers are all-time; everything else follows the range, which runs no
   * query: every day of the longest window is already here.
   */
  let { stats, activity }: { stats: DashboardStats; activity: readonly ActivityItem[] } = $props();

  let rangeKey = $state<RangeKey>(DEFAULT_RANGE);
  let range = $derived(rangeFor(rangeKey));
  let buckets = $derived(buildBuckets(stats.today, range));
  const total = (series: readonly Bucket[]) => series.reduce((sum, b) => sum + b.value, 0);

  // Pinned to the restaurant's zone: unpinned, an instant renders in the reader's zone.
  let day = $derived(
    zonedDateFormat(stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  let history = $derived(stats.history);

  let signupDelta = $derived(flowDelta(history.signups, stats.today, range));
  let clickDelta = $derived(flowDelta(history.clicks, stats.today, range));
  let redemptionDelta = $derived(flowDelta(history.redemptions, stats.today, range));

  // One tile per door the restaurant has; the rate and its words are the use rule's.
  let showClicks = $derived(redeemsOnline(stats.redemption));
  let showRedemptions = $derived(redeemsInStore(stats.redemption));
  let wording = $derived(USE_WORDING[stats.redemption]);
  let engagement = $derived(wording.engagement);

  let clickBuckets = $derived(bucketSum(history.clicks, buckets));
  let redemptionBuckets = $derived(bucketSum(history.redemptions, buckets));
  let signupBuckets = $derived(bucketSum(history.signups, buckets));

  // Sparklines come from the same buckets as the charts, so the two shapes cannot disagree.
  let signupSpark = $derived(signupBuckets.map((b) => b.value));
  let clickSpark = $derived(clickBuckets.map((b) => b.value));
  let redemptionSpark = $derived(redemptionBuckets.map((b) => b.value));

  // The tiles' sparklines are `aria-hidden`; their series are columns of this chart's table.
  let tableColumns = $derived([
    ...(showClicks ? [{ label: 'Clicks', buckets: clickBuckets }] : []),
    ...(showRedemptions ? [{ label: 'Redemptions', buckets: redemptionBuckets }] : [])
  ]);

  // The plot's shape in words; the busiest bucket is a week on the 90-day range.
  let signupsCaption = $derived.by(() => {
    const busiest = formatCount(Math.max(...signupSpark, 0));
    const peak =
      range.grain === 'day' ? `${busiest} on the busiest day` : `${busiest} in the busiest week`;
    return `Last ${range.label} · ${countOf(total(signupBuckets), 'signup')} · ${peak}`;
  });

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
            ? `You're holding at ${formatCount(stats.reviews.current)}. A review request follows a day or two after a guest ${engagement}.`
            : ''
        };
      default:
        return {
          buckets: [],
          emptyTitle: 'No review counts yet',
          emptyDescription: stats.hasPlaceId
            ? "We'll start counting your Google reviews within a day."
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

<h2 class="sr-only">Results</h2>
<div class="mt-7">
  <!-- The lamp on this screen belongs to the signups tile, not the range. -->
  <Segmented options={RANGES} bind:value={rangeKey} label="Time range" />
</div>

<!-- Four tiles at most, and exactly one of them lit: the number this page is about. -->
<div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <StatTile
    label="VIP signups · all time"
    value={formatCount(stats.signups)}
    delta={signupDelta}
    previousLabel={range.previousLabel}
    spark={signupSpark}
    color="var(--chart-2)"
    lit
  />
  {#if showClicks}
    <StatTile
      label="Welcome offer clicks · all time"
      value={formatCount(stats.clicked)}
      delta={clickDelta}
      previousLabel={range.previousLabel}
      sub="Welcome-offer guests who opened their ordering link"
      spark={clickSpark}
      color="var(--chart-1)"
    />
  {/if}
  {#if showRedemptions}
    <StatTile
      label="In-store redemptions · all time"
      value={formatCount(stats.redeemed)}
      delta={redemptionDelta}
      previousLabel={range.previousLabel}
      sub="Welcome-offer guests who showed their gift to staff"
      spark={redemptionSpark}
      color="var(--chart-5)"
    />
  {/if}
  <StatTile
    label={wording.rateLabel}
    value={stats.rate === null ? '' : formatPercent(stats.rate)}
    empty={stats.rate === null ? 'No rate yet' : undefined}
    sub={stats.rate === null
      ? 'No welcome offers sent yet'
      : `${formatCount(stats.used)} of ${formatCount(stats.issued)} welcome offers ${wording.counted}`}
    meter={stats.rate}
    color="var(--chart-4)"
  />
</div>

<!-- The shape of the thing the page is about, beside what just happened. -->
<div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
  <TrendCard
    title="Signups by {range.grain}"
    description={signupsCaption}
    form="bar"
    buckets={signupBuckets}
    grain={range.grain}
    color="var(--chart-2)"
    seriesLabel="Signups"
    columns={tableColumns}
    empty={stats.signups === 0}
    emptyTitle="No signups yet"
    emptyDescription="Guests appear here as soon as the first one scans your table card."
  />

  <ActivityCard items={activity} />
</div>

<div
  class={[
    'mt-4 grid gap-4',
    sourceRows.length > 0 && 'lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]'
  ]}
>
  <TrendCard
    title="New Google reviews"
    description="Reviews gained since this window opened. A review request follows a day or two after a guest {engagement}."
    form="area"
    buckets={reviewChart.buckets}
    grain={range.grain}
    color="var(--chart-3)"
    seriesLabel="New reviews"
    emptyTitle={reviewChart.emptyTitle}
    emptyDescription={reviewChart.emptyDescription}
  >
    {#snippet footer()}
      {#if stats.reviews}
        <p class="text-xs text-muted-foreground">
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
    <Card.Root class="h-full gap-3">
      <Card.Header>
        <Card.Title class="text-lg font-bold">Signups by source</Card.Title>
        <Card.Description class="leading-relaxed">
          Guests who joined in this range, by where they scanned the code, and how many have used
          their welcome gift since.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <Table.Root class="tabular-nums">
          <Table.Header>
            <Table.Row>
              <Table.Head>Source</Table.Head>
              <Table.Head class="text-end">Signups</Table.Head>
              <Table.Head class="text-end">Used</Table.Head>
              <Table.Head class="text-end">Rate</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each sourceRows as row (row.key)}
              <Table.Row>
                <Table.Cell class="whitespace-normal">
                  <span class="flex flex-wrap items-center gap-1.5">
                    {row.name}
                    {#if row.retired}<Badge variant="off" size="sm">Retired</Badge>{/if}
                  </span>
                </Table.Cell>
                <Table.Cell class="text-end">{formatCount(row.signups)}</Table.Cell>
                <Table.Cell class="text-end">{formatCount(row.used)}</Table.Cell>
                <Table.Cell class="text-end">
                  {row.rate === null ? 'Not yet' : formatPercent(row.rate)}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </Card.Content>
    </Card.Root>
  {/if}
</div>
