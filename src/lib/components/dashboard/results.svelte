<script lang="ts">
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import * as Card from '$lib/components/ui/card';
  import ActivityCard from './activity-card.svelte';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import {
    bucketSum,
    buildBuckets,
    DEFAULT_RANGE,
    flowDelta,
    rangeFor,
    RANGES,
    type RangeKey
  } from '$lib/dashboard/series';
  import { reviewChartState } from '$lib/dashboard/review-chart';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { usedFor } from '$lib/redemption';
  import type { ActivityItem } from '$lib/dashboard/activity';
  import type { DashboardStats } from '$lib/dashboard/stats';

  /**
   * The whole results block, rendered by both the owner dashboard and the demo.
   * `stats.redemption` decides which engagement tiles are drawn. The tiles' big
   * numbers are all-time; their deltas, sparklines and the charts follow the
   * range, which runs no query: every day of the longest window is already here.
   *
   * `activity` is optional and real: the demo passes none, and an empty list is
   * drawn as an empty list rather than filled with a sample.
   */
  let { stats, activity = [] }: { stats: DashboardStats; activity?: readonly ActivityItem[] } =
    $props();

  let rangeKey = $state<RangeKey>(DEFAULT_RANGE);
  let range = $derived(rangeFor(rangeKey));
  let buckets = $derived(buildBuckets(stats.today, range));

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
  // Pinned to the restaurant's zone: unpinned, an instant renders in the reader's zone.
  let day = $derived(
    zonedDateFormat(stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  let history = $derived(stats.history);

  let signupDelta = $derived(flowDelta(history.signups, stats.today, range));
  let clickDelta = $derived(flowDelta(history.clicks, stats.today, range));
  let redemptionDelta = $derived(flowDelta(history.redemptions, stats.today, range));

  let showClicks = $derived(stats.redemption !== 'in-store');
  let showRedemptions = $derived(stats.redemption !== 'online');

  // The numerator is `usedFor`, the same choice the campaign pages make.
  let rate = $derived.by(() => {
    const count = usedFor(stats.redemption, stats);
    const value = stats.issued > 0 ? count / stats.issued : null;
    if (showClicks && showRedemptions) {
      return { label: 'Offer use rate', value, count, how: 'used online or in store' };
    }
    if (showRedemptions) {
      return { label: 'Redemption rate', value, count, how: 'redeemed in store' };
    }
    return { label: 'Click-through rate', value, count, how: 'sent' };
  });

  let engagement = $derived(
    showClicks && showRedemptions
      ? 'uses their gift, online or in store'
      : showRedemptions
        ? 'redeems their gift in store'
        : 'uses their ordering link'
  );

  let clickBuckets = $derived(bucketSum(history.clicks, buckets));
  let redemptionBuckets = $derived(bucketSum(history.redemptions, buckets));
  let signupBuckets = $derived(bucketSum(history.signups, buckets));

  // Sparklines come from the same buckets as the charts, so the two shapes cannot disagree.
  let signupSpark = $derived(signupBuckets.map((b) => b.value));
  let clickSpark = $derived(clickBuckets.map((b) => b.value));
  let redemptionSpark = $derived(redemptionBuckets.map((b) => b.value));

  // Stated in words beside the chart's title, because the plot is `aria-hidden`
  // furniture until the table under it is opened.
  let signupsInRange = $derived(signupBuckets.reduce((sum, b) => sum + b.value, 0));
  let busiestDay = $derived(Math.max(...signupBuckets.map((b) => b.value), 0));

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
            ? `You're holding at ${num.format(stats.reviews.current)}. A review request follows a day or two after a guest ${engagement}.`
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
      const signups = bucketSum(source.signups, buckets).reduce((sum, b) => sum + b.value, 0);
      const used = bucketSum(source.used, buckets).reduce((sum, b) => sum + b.value, 0);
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

<div class="mt-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
  <h2 class="font-display text-5xl sm:text-6xl">Results</h2>

  <!-- The segmented pill: a card with one charcoal item, never the lamp. The
       lamp on this screen belongs to the signups tile. -->
  <ToggleGroup.Root
    type="single"
    variant="outline"
    value={rangeKey}
    onValueChange={(value) => {
      // bits-ui clears a single-select group when the active item is clicked again.
      if (value) rangeKey = value as RangeKey;
    }}
    class="gap-1 rounded-xl bg-card p-1 shadow-hard *:h-10 *:rounded-[0.75rem] *:border-0 *:bg-transparent *:px-4 *:font-bold *:data-[state=on]:bg-foreground *:data-[state=on]:text-background"
    aria-label="Time range"
  >
    {#each RANGES as option (option.key)}
      <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
    {/each}
  </ToggleGroup.Root>
</div>

<p class="mt-3 max-w-prose text-sm text-muted-foreground">
  The big numbers are all-time. Everything else (the changes, the shapes, the charts) follows the
  range you pick.
</p>

<!-- Four tiles at most, and exactly one of them lit: the number this page is about. -->
<div class="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
  <StatTile
    label="VIP signups"
    value={num.format(stats.signups)}
    delta={signupDelta}
    deltaKind="total"
    previousLabel={range.previousLabel}
    deltaFormat={(n) => num.format(n)}
    sub="{num.format(stats.signupsThisWeek)} joined in the last 7 days"
    spark={signupSpark}
    color="var(--chart-2)"
    lit
  />
  {#if showClicks}
    <StatTile
      label="Welcome offer clicks"
      value={num.format(stats.clicked)}
      delta={clickDelta}
      deltaKind="total"
      previousLabel={range.previousLabel}
      deltaFormat={(n) => num.format(n)}
      sub="Welcome-offer guests who opened their ordering link"
      spark={clickSpark}
      color="var(--chart-1)"
    />
  {/if}
  {#if showRedemptions}
    <StatTile
      label="In-store redemptions"
      value={num.format(stats.redeemed)}
      delta={redemptionDelta}
      deltaKind="total"
      previousLabel={range.previousLabel}
      deltaFormat={(n) => num.format(n)}
      sub="Welcome-offer guests who showed their gift to staff"
      spark={redemptionSpark}
      color="var(--chart-5)"
    />
  {/if}
  <StatTile
    label={rate.label}
    value={rate.value === null ? '' : pct.format(rate.value)}
    empty={rate.value === null ? 'No rate yet' : undefined}
    sub={rate.value === null
      ? 'No welcome offers sent yet'
      : `${num.format(rate.count)} of ${num.format(stats.issued)} welcome offers ${rate.how}`}
    meter={rate.value}
    color="var(--chart-4)"
  />
</div>

<!-- The shape of the thing the page is about, beside what just happened. -->
<div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
  <TrendCard
    title="Signups by day"
    description="Last {range.label} · {num.format(signupsInRange)}
    {signupsInRange === 1 ? 'signup' : 'signups'} · {num.format(busiestDay)} on the busiest day"
    form="bar"
    buckets={signupBuckets}
    grain={range.grain}
    color="var(--chart-2)"
    seriesLabel="Signups"
    format={(v) => num.format(v)}
    empty={stats.signups === 0}
    emptyTitle="No signups yet"
    emptyDescription="Guests appear here as soon as the first one scans your table card."
  />

  <ActivityCard items={activity} />
</div>

<div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
  <TrendCard
    title="New Google reviews"
    description="Reviews gained since this window opened. A review request follows a day or two after a guest {engagement}."
    form="area"
    buckets={reviewChart.buckets}
    grain={range.grain}
    color="var(--chart-3)"
    seriesLabel="New reviews"
    format={(v) => num.format(v)}
    emptyTitle={reviewChart.emptyTitle}
    emptyDescription={reviewChart.emptyDescription}
  >
    {#snippet footer()}
      {#if stats.reviews}
        <p class="text-xs text-muted-foreground">
          {num.format(stats.reviews.current)} total &middot; started at {num.format(
            stats.reviews.start
          )}{#if stats.reviews.rating !== null}&nbsp;&middot; {stats.reviews.rating} average{/if}
          &middot; as of {day.format(new Date(stats.reviews.updatedAt))}
        </p>
      {/if}
    {/snippet}
  </TrendCard>

  {#if sourceRows.length > 0}
    <!-- A table, not a chart: the chart ramp is one hue and cannot carry a series per partner. -->
    <Card.Root class="h-full gap-3 ring-0 shadow-hard">
      <Card.Header>
        <Card.Title class="text-lg font-bold">Signups by source</Card.Title>
        <Card.Description class="leading-relaxed">
          Guests who joined in this range, by where they scanned the code, and how many have used
          their welcome gift since.
        </Card.Description>
      </Card.Header>
      <Card.Content class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b-2 border-muted text-xs font-bold text-muted-foreground">
              <th scope="col" class="py-2.5 pr-3 text-start">Source</th>
              <th scope="col" class="px-3 py-2.5 text-end">Signups</th>
              <th scope="col" class="px-3 py-2.5 text-end">Used</th>
              <th scope="col" class="py-2.5 pl-3 text-end">Rate</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-muted">
            {#each sourceRows as row (row.key)}
              <tr>
                <th scope="row" class="py-2.5 pr-3 text-start font-normal">
                  {row.name}
                  {#if row.retired}
                    <span
                      class="ms-1.5 rounded-full bg-muted px-2 py-0.5 align-middle text-xs font-bold text-muted-foreground"
                    >
                      Retired
                    </span>
                  {/if}
                </th>
                <td class="px-3 py-2.5 text-end tabular-nums">{num.format(row.signups)}</td>
                <td class="px-3 py-2.5 text-end tabular-nums">{num.format(row.used)}</td>
                <td class="py-2.5 pl-3 text-end tabular-nums">
                  {#if row.rate === null}
                    <span class="text-muted-foreground">Not yet</span>
                  {:else}
                    {pct.format(row.rate)}
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </Card.Content>
    </Card.Root>
  {/if}
</div>

<!--
  Not in the mock, and kept anyway: a sparkline is `aria-hidden` and has no
  table under it, so without these two cards the day-by-day clicks and
  redemptions are reachable by hovering a tile's drawing and no other way.
-->
{#if showClicks || showRedemptions}
  <div class={['mt-4 grid gap-4', showClicks && showRedemptions && 'lg:grid-cols-2']}>
    {#if showClicks}
      <TrendCard
        title="Welcome offer clicks"
        description="Guests opening the tracked ordering link in their messages."
        form="bar"
        buckets={clickBuckets}
        grain={range.grain}
        color="var(--chart-1)"
        seriesLabel="Clicks"
        format={(v) => num.format(v)}
        empty={stats.clicked === 0}
        emptyTitle="No link clicks yet"
        emptyDescription="Clicks appear here as soon as a VIP uses the ordering link in their welcome message."
      />
    {/if}

    {#if showRedemptions}
      <TrendCard
        title="In-store redemptions"
        description="Guests tapping “Redeem in store” on their gift, in front of your staff."
        form="bar"
        buckets={redemptionBuckets}
        grain={range.grain}
        color="var(--chart-5)"
        seriesLabel="Redemptions"
        format={(v) => num.format(v)}
        empty={stats.redeemed === 0}
        emptyTitle="No in-store redemptions yet"
        emptyDescription="Redemptions appear here as soon as a VIP shows their welcome gift to staff."
      />
    {/if}
  </div>
{/if}
