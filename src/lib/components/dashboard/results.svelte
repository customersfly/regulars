<script lang="ts">
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import {
    bucketSum,
    buildBuckets,
    DEFAULT_RANGE,
    flowDelta,
    levelDelta,
    rangeFor,
    RANGES,
    type RangeKey
  } from '$lib/dashboard/series';
  import { reviewChartState } from '$lib/dashboard/review-chart';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { usedFor } from '$lib/redemption';
  import { Badge } from '$lib/components/ui/badge';
  import * as Table from '$lib/components/ui/table';
  import type { DashboardStats } from '$lib/dashboard/stats';

  /**
   * The whole results block, rendered by both the owner dashboard and the demo.
   * `stats.redemption` decides which engagement tiles are drawn. The tiles' big
   * numbers are all-time; their deltas, sparklines and the charts follow the
   * range, which runs no query: every day of the longest window is already here.
   */
  let { stats }: { stats: DashboardStats } = $props();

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
  let reviewDelta = $derived(
    levelDelta(history.reviews, stats.today, range, history.reviewBaseline)
  );

  let showClicks = $derived(stats.redemption !== 'in-store');
  let showRedemptions = $derived(stats.redemption !== 'online');
  let tileCount = $derived(3 + (showClicks ? 1 : 0) + (showRedemptions ? 1 : 0));
  // Five tiles fill a six-column row as 2+2+2 over 3+3 (see the grid below).
  let narrow = $derived(tileCount === 5 ? 'lg:col-span-2' : undefined);
  let wide = $derived(tileCount === 5 ? 'lg:col-span-3' : undefined);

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

  let reviewSpark = $derived(reviewChart.buckets.map((b) => b.value));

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

<div class="mt-8 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div>
    <h2 class="font-display text-xl font-semibold tracking-tight">How it's going</h2>
    <p class="mt-1 max-w-prose text-sm text-muted-foreground">
      The big numbers are all-time. Everything else (the changes, the shapes, the charts) follows
      the range you pick.
    </p>
  </div>
  <ToggleGroup.Root
    type="single"
    size="sm"
    variant="outline"
    value={rangeKey}
    onValueChange={(value) => {
      // bits-ui clears a single-select group when the active item is clicked again.
      if (value) rangeKey = value as RangeKey;
    }}
    class="rounded-full bg-card p-1 shadow-sm *:rounded-full *:border-0 *:data-[state=on]:bg-primary *:data-[state=on]:text-primary-foreground"
    aria-label="Time range"
  >
    {#each RANGES as option (option.key)}
      <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
    {/each}
  </ToggleGroup.Root>
</div>

<!-- Five tiles are never five across (under 200px each); 2+2+2 over 3+3 on a six-column grid. -->
<div class={['mt-4 grid gap-4 sm:grid-cols-2', tileCount === 5 && 'lg:grid-cols-6']}>
  <div class={narrow}>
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
    />
  </div>
  {#if showClicks}
    <div class={narrow}>
      <StatTile
        label="Link clicks"
        value={num.format(stats.clicked)}
        delta={clickDelta}
        deltaKind="total"
        previousLabel={range.previousLabel}
        deltaFormat={(n) => num.format(n)}
        sub="Welcome-offer guests who opened their ordering link"
        spark={clickSpark}
        color="var(--chart-1)"
      />
    </div>
  {/if}
  {#if showRedemptions}
    <div class={narrow}>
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
    </div>
  {/if}
  <div class={wide}>
    <StatTile
      label={rate.label}
      value={rate.value === null ? '—' : pct.format(rate.value)}
      sub={rate.value === null
        ? 'No welcome offers sent yet'
        : `${num.format(rate.count)} of ${num.format(stats.issued)} welcome offers ${rate.how}`}
      meter={rate.value}
      color="var(--chart-4)"
    />
  </div>
  <div class={wide}>
    <StatTile
      label="Google reviews"
      value={stats.reviews ? num.format(stats.reviews.current) : '—'}
      delta={reviewDelta}
      previousLabel={reviewDelta ? range.previousLabel : undefined}
      deltaFormat={(n) => num.format(n)}
      sub={stats.reviews
        ? [
            `Started at ${num.format(stats.reviews.start)}`,
            stats.reviews.rating !== null ? `${stats.reviews.rating} average` : null,
            `as of ${day.format(new Date(stats.reviews.updatedAt))}`
          ]
            .filter(Boolean)
            .join(' · ')
        : stats.hasPlaceId
          ? 'Counting starts within a day'
          : 'Google listing not connected yet'}
      spark={reviewSpark}
      sparkForm="line"
      color="var(--chart-3)"
    />
  </div>
</div>

<div class={['mt-4 grid gap-4 lg:grid-cols-2', showClicks && showRedemptions && 'xl:grid-cols-3']}>
  {#if showClicks}
    <div>
      <TrendCard
        title="Link clicks"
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
    </div>
  {/if}

  {#if showRedemptions}
    <div>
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
    </div>
  {/if}

  <div>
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
            )}
            &middot; as of {day.format(new Date(stats.reviews.updatedAt))}
          </p>
        {/if}
      {/snippet}
    </TrendCard>
  </div>
</div>

{#if sourceRows.length > 0}
  <!-- A table, not a chart: the chart ramp is one hue and cannot carry a series per partner. -->
  <section class="mt-4 rounded-xl border bg-card p-5">
    <h3 class="font-display text-lg font-semibold tracking-tight">Signups by source</h3>
    <p class="mt-1 max-w-prose text-sm text-muted-foreground">
      Guests who joined in this range, by where they scanned the code, and how many of them have
      used their welcome gift since.
    </p>
    <div class="mt-4 overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Source</Table.Head>
            <Table.Head class="text-right">Signups</Table.Head>
            <Table.Head class="text-right">Used their gift</Table.Head>
            <Table.Head class="text-right">Rate</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each sourceRows as row (row.key)}
            <Table.Row>
              <Table.Cell>
                {row.name}
                {#if row.retired}
                  <Badge variant="outline" class="ms-2 align-middle text-[10px]">Retired</Badge>
                {/if}
              </Table.Cell>
              <Table.Cell class="text-right tabular-nums">{num.format(row.signups)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums">{num.format(row.used)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums">
                {row.rate === null ? '—' : pct.format(row.rate)}
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </section>
{/if}
