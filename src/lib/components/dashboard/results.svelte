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
   * ## Tiles are lifetime, everything else is the window
   *
   * The four tiles carry all-time totals and never change with the range; their
   * *deltas*, their sparklines and the charts all do. That split is what keeps
   * the page readable — "this is where we are" in the big number, "this is how
   * it has been going" in everything around it — and it is why the range
   * control sits above the tiles rather than between them and the charts:
   * three of the four things on this page answer to it, so a control parked
   * halfway down implied that the tiles above it did not.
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
  /** Signups per bucket. Drawn only in a tile's sparkline — there is no
      signups chart, because the number an owner acts on is the click. */
  let signupBuckets = $derived(bucketSum(history.signups, buckets));

  // The bare values, which is all a sparkline takes. Derived from the same
  // buckets the charts are drawn from, so the shape in a tile and the shape
  // under it cannot disagree.
  let signupSpark = $derived(signupBuckets.map((b) => b.value));
  let clickSpark = $derived(clickBuckets.map((b) => b.value));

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

  // Cumulative new reviews across the window, when there are any to draw.
  // Empty in every other `reviewChartState` — a sparkline with nothing behind
  // it renders nothing, which is the right answer beside a "—".
  let reviewSpark = $derived(reviewChart.buckets.map((b) => b.value));
</script>

<!--
  One control, above everything it scopes. Not one per card: two charts on
  different windows invite the reader to compare them anyway, and then the
  comparison is wrong.
-->
<div use:reveal class="mt-8 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div>
    <h2 class="font-display text-xl font-semibold tracking-tight">How it's going</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      The big numbers are all-time. Everything else — the changes, the shapes, the charts —
      follows the range you pick.
    </p>
  </div>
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
    class="rounded-full bg-card p-1 shadow-sm *:rounded-full *:border-0 *:data-[state=on]:bg-primary *:data-[state=on]:text-primary-foreground"
    aria-label="Time range"
  >
    {#each RANGES as option (option.key)}
      <ToggleGroup.Item value={option.key}>{option.label}</ToggleGroup.Item>
    {/each}
  </ToggleGroup.Root>
</div>

<div class="mt-4 grid gap-4 sm:grid-cols-2">
  <div use:reveal>
    <StatTile
      icon={UsersIcon}
      label="VIP signups"
      value={num.format(stats.signups)}
      delta={signupDelta}
      previousLabel={range.previousLabel}
      deltaFormat={(n) => num.format(n)}
      sub="{num.format(stats.signupsThisWeek)} joined in the last 7 days"
      spark={signupSpark}
      color="var(--chart-2)"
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
      spark={clickSpark}
      color="var(--chart-1)"
    />
  </div>
  <div use:reveal={120}>
    <StatTile
      icon={PercentIcon}
      label="Click-through rate"
      value={stats.clickRate === null ? '—' : pct.format(stats.clickRate)}
      sub={stats.clickRate === null
        ? 'No welcome offers sent yet'
        : `${num.format(stats.clicked)} of ${num.format(stats.issued)} welcome offers sent`}
      meter={stats.clickRate}
      color="var(--chart-4)"
    />
  </div>
  <div use:reveal={180}>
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
      spark={reviewSpark}
      sparkForm="line"
      color="var(--chart-3)"
    />
  </div>
</div>

<div class="mt-4 grid gap-4 lg:grid-cols-2">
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
