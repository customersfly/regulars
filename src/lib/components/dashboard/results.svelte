<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import StarIcon from '@lucide/svelte/icons/star';
  import TicketCheckIcon from '@lucide/svelte/icons/ticket-check';
  import UsersIcon from '@lucide/svelte/icons/users';
  import WalletIcon from '@lucide/svelte/icons/wallet';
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
  import type { DashboardStats } from '$lib/dashboard/stats';

  /**
   * The whole results block — four headline numbers, one range control, two
   * charts. Both dashboards render this: the owner's from their restaurant's
   * rows, the public demo's from the demo restaurant plus its baseline, so the
   * page a prospect is shown is the page they would get.
   *
   * ## Tiles are lifetime, charts are the window
   *
   * The four tiles carry all-time totals and never change with the range; their
   * *deltas* do. The charts show only the selected window. That split is what
   * keeps the page readable: "this is where we are" above, "this is how it has
   * been going" below, and nothing on screen is ambiguous about which it is.
   *
   * Switching ranges runs no query. The server sends every day of the longest
   * window and its comparison, so all three ranges are already here — which is
   * the difference between a control that feels instant and one that flickers.
   */
  let { stats }: { stats: DashboardStats } = $props();

  let rangeKey = $state<RangeKey>(DEFAULT_RANGE);
  let range = $derived(rangeFor(rangeKey));
  let buckets = $derived(buildBuckets(stats.today, range));

  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });
  // Axis ticks get the compact form — "$1.2K" — because five of them at full
  // width would collide, and a tick is a landmark rather than a figure to quote.
  const compactMoney = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1
  });
  const num = new Intl.NumberFormat('en-US');
  /**
   * Pinned to the restaurant's zone, like every other date on this page.
   *
   * These two labels — "as of" and "counting since" — are instants rather than
   * calendar days, so left unpinned they render in whatever zone the *reader*
   * happens to be in. An Auckland reading taken on the 30th is 21:00Z on the
   * 29th, and its owner checking in from London was told "as of Jul 29" about
   * their own Jul 30.
   */
  let day = $derived(
    zonedDateFormat(stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  let history = $derived(stats.history);

  let signupDelta = $derived(flowDelta(history.signups, stats.today, range));
  let redeemedDelta = $derived(flowDelta(history.redemptions, stats.today, range));
  let revenueDelta = $derived(flowDelta(history.estimatedCents, stats.today, range));
  let reviewDelta = $derived(
    levelDelta(history.reviews, stats.today, range, history.reviewBaseline)
  );

  /** Estimated revenue per bucket, in dollars — cents would make the axis unreadable. */
  let revenueBuckets = $derived(
    bucketSum(history.estimatedCents, buckets).map((b) => ({ ...b, value: b.value / 100 }))
  );

  /**
   * How the revenue figure describes itself, in three states.
   *
   * The middle one is the whole reason `avgCheck` carries its source: a
   * restaurant with no average check set still gets an estimate, derived from
   * the checks its own staff recorded, and saying "your average check" about a
   * number the owner never gave us would put words in their mouth. The tile
   * names the sample; the card below spells out the arithmetic.
   */
  let avgCheck = $derived(stats.avgCheck);
  let checkCount = $derived(
    `${num.format(avgCheck.sampleSize)} recorded check${avgCheck.sampleSize === 1 ? '' : 's'}`
  );
  let revenueSub = $derived.by(() => {
    const recorded = money.format(stats.recordedCents / 100);
    switch (avgCheck.source) {
      case 'configured':
        return `Estimated · ${recorded} of it recorded from checks`;
      case 'recorded':
        return `Estimated from your ${checkCount} · ${recorded} of it recorded`;
      default:
        return 'Recorded from check amounts entered at redemption';
    }
  });
  let revenueDescription = $derived.by(() => {
    const avg = money.format(avgCheck.cents / 100);
    switch (avgCheck.source) {
      case 'configured':
        return `Estimated: recorded checks, plus redemptions without one at your ${avg} average check.`;
      case 'recorded':
        return `Estimated: recorded checks, plus redemptions without one at ${avg} — the average of your ${checkCount}.`;
      default:
        return 'Recorded check amounts entered at redemption.';
    }
  });

  /**
   * The review chart plots **new reviews accumulated across the window**, not the
   * running total — see `reviewChartState`, which decides between that and the
   * three states where there is nothing honest to draw. The wording for each
   * lives here; the reasoning lives there, under test.
   */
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
        // Covers both "we started counting yesterday" and "we have a fortnight
        // but you asked for 90 days" — in either case we cannot say where this
        // window opened, and a shorter one may well be answerable.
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
            ? `You're holding at ${num.format(stats.reviews.current)}. Every redeemed offer sends a review request straight away.`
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
</script>

<div class="mt-8 grid gap-4 sm:grid-cols-2">
  <div use:reveal>
    <StatTile
      icon={UsersIcon}
      label="VIP signups"
      value={num.format(stats.signups)}
      delta={signupDelta}
      previousLabel={range.previousLabel}
      deltaFormat={(n) => num.format(n)}
      sub="{num.format(stats.signupsThisWeek)} joined in the last 7 days"
    />
  </div>
  <div use:reveal={60}>
    <StatTile
      icon={TicketCheckIcon}
      label="Offers redeemed"
      value={num.format(stats.redeemed)}
      delta={redeemedDelta}
      previousLabel={range.previousLabel}
      deltaFormat={(n) => num.format(n)}
      sub={stats.redemptionRate === null
        ? 'No offers issued yet'
        : `${Math.round(stats.redemptionRate * 100)}% of ${num.format(stats.issued)} offers redeemed`}
    />
  </div>
  <div use:reveal>
    <StatTile
      icon={WalletIcon}
      label="Revenue from returning VIPs"
      value={money.format(stats.estimatedCents / 100)}
      delta={revenueDelta}
      previousLabel={range.previousLabel}
      deltaFormat={(n) => money.format(n / 100)}
      sub={revenueSub}
    />
  </div>
  <div use:reveal={60}>
    <StatTile
      icon={StarIcon}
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
    />
  </div>
</div>

<!--
  One control, in its own row above everything it scopes. Not one per card: two
  charts on different windows invite the reader to compare them anyway, and then
  the comparison is wrong.
-->
<div use:reveal class="mt-6 flex flex-wrap items-center justify-between gap-3">
  <h2 class="text-sm font-medium text-muted-foreground">How it's been going</h2>
  <ToggleGroup.Root
    type="single"
    size="sm"
    variant="outline"
    value={rangeKey}
    onValueChange={(value) => {
      // bits-ui clears a single-select group when the active item is clicked
      // again. There is no "no range" state to show, so the click is a no-op.
      if (value) rangeKey = value as RangeKey;
    }}
    aria-label="Time range"
  >
    {#each RANGES as option (option.key)}
      <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
    {/each}
  </ToggleGroup.Root>
</div>

<div class="mt-3 grid gap-4 lg:grid-cols-2">
  <div use:reveal>
    <TrendCard
      title="Revenue from returning VIPs"
      description={revenueDescription}
      form="bar"
      buckets={revenueBuckets}
      grain={range.grain}
      color="var(--chart-1)"
      seriesLabel="Revenue"
      format={(v) => money.format(v)}
      axisFormat={(v) => compactMoney.format(v)}
      minMax={20}
      empty={stats.redeemed === 0}
      emptyTitle="No redemptions yet"
      emptyDescription="Revenue appears here as soon as your first VIP redeems an offer."
    >
      {#snippet footer()}
        <p class="text-xs text-muted-foreground">
          Recorded to date: <span class="font-medium text-foreground"
            >{money.format(stats.recordedCents / 100)}</span
          >
          {#if avgCheck.source === 'none'}
            &middot; ask CustomersFly to set your average check and we'll estimate the rest.
          {:else if avgCheck.source === 'recorded'}
            &middot; ask CustomersFly to set your average check and we'll use that instead of
            estimating one from your receipts.
          {/if}
        </p>
      {/snippet}
    </TrendCard>
  </div>

  <div use:reveal={60}>
    <TrendCard
      title="New Google reviews"
      description="Reviews gained since this window opened. Every redemption sends a review request straight away."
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
