<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import PercentIcon from '@lucide/svelte/icons/percent';
  import StarIcon from '@lucide/svelte/icons/star';
  import UsersIcon from '@lucide/svelte/icons/users';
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

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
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
  let clickDelta = $derived(flowDelta(history.clicks, stats.today, range));
  let reviewDelta = $derived(
    levelDelta(history.reviews, stats.today, range, history.reviewBaseline)
  );

  /** Link clicks per bucket, for the flow chart beside the reviews. */
  let clickBuckets = $derived(bucketSum(history.clicks, buckets));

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
            ? `You're holding at ${num.format(stats.reviews.current)}. A review request follows a day or two after a guest uses their ordering link.`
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
      icon={MousePointerClickIcon}
      label="Link clicks"
      value={num.format(stats.clicked)}
      delta={clickDelta}
      previousLabel={range.previousLabel}
      deltaFormat={(n) => num.format(n)}
      sub="Guests who opened their tracked ordering link"
    />
  </div>
  <div use:reveal>
    <StatTile
      icon={PercentIcon}
      label="Click-through rate"
      value={stats.clickRate === null ? '—' : pct.format(stats.clickRate)}
      sub={stats.clickRate === null
        ? 'No welcome offers sent yet'
        : `${num.format(stats.clicked)} of ${num.format(stats.issued)} welcome offers sent`}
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

  <div use:reveal={60}>
    <TrendCard
      title="New Google reviews"
      description="Reviews gained since this window opened. A review request follows a day or two after a guest uses their ordering link."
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
