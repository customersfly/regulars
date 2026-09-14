<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import StatTile from './stat-tile.svelte';
  import TrendCard from './trend-card.svelte';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import PercentIcon from '@lucide/svelte/icons/percent';
  import StarIcon from '@lucide/svelte/icons/star';
  import StoreIcon from '@lucide/svelte/icons/store';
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
  import { usedFor } from '$lib/redemption';
  import { Badge } from '$lib/components/ui/badge';
  import * as Table from '$lib/components/ui/table';
  import type { DashboardStats } from '$lib/dashboard/stats';

  /**
   * The whole results block — the headline numbers, one range control, the
   * charts. Both dashboards render this: the owner's from their restaurant's
   * rows, the public demo's from the demo restaurant plus its baseline, so the
   * page a prospect is shown is the page they would get.
   *
   * ## Which tiles, decided by the restaurant's doors
   *
   * `stats.redemption` says how this restaurant's guests use their offer, and
   * the block draws the engagement tile for each door it has: link clicks for
   * an online door, in-store redemptions for an in-store door, both for
   * `both` — four tiles for a restaurant with one door, five with two. The
   * rate tile follows: a click-through rate where clicks are the only signal,
   * a redemption rate at a counter, and an "offer use rate" over both when a
   * guest could have gone either way. A click tile on a counter restaurant
   * would sit at zero forever and read as a product that is not working.
   *
   * ## Tiles are lifetime, everything else is the window
   *
   * The tiles carry all-time totals and never change with the range; their
   * *deltas*, their sparklines and the charts all do. That split is what keeps
   * the page readable — "this is where we are" in the big number, "this is how
   * it has been going" in everything around it — and it is why the range
   * control sits above the tiles rather than between them and the charts:
   * most of what is on this page answers to it, so a control parked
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
  let redemptionDelta = $derived(flowDelta(history.redemptions, stats.today, range));
  let reviewDelta = $derived(
    levelDelta(history.reviews, stats.today, range, history.reviewBaseline)
  );

  /** Which doors the restaurant's links have — see the header comment. */
  let showClicks = $derived(stats.redemption !== 'in-store');
  let showRedemptions = $derived(stats.redemption !== 'online');
  let tileCount = $derived(3 + (showClicks ? 1 : 0) + (showRedemptions ? 1 : 0));

  /**
   * The rate tile, in the terms of the door(s) it counts. The numerator is
   * `usedFor`, the same choice the campaign pages make, so a restaurant
   * switched from `both` to `in-store` is not shown its old online clicks as
   * redemptions — and the caption is always the figure's own working.
   */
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

  /** How a review request is earned, in the words of the door(s) this restaurant has. */
  let engagement = $derived(
    showClicks && showRedemptions
      ? 'uses their gift, online or in store'
      : showRedemptions
        ? 'redeems their gift in store'
        : 'uses their ordering link'
  );

  /** Link clicks per bucket, for the flow chart beside the reviews. */
  let clickBuckets = $derived(bucketSum(history.clicks, buckets));
  /** In-store redemptions per bucket, the other flow chart. */
  let redemptionBuckets = $derived(bucketSum(history.redemptions, buckets));
  /** Signups per bucket. Drawn only in a tile's sparkline — there is no
      signups chart, because the number an owner acts on is the engagement. */
  let signupBuckets = $derived(bucketSum(history.signups, buckets));

  // The bare values, which is all a sparkline takes. Derived from the same
  // buckets the charts are drawn from, so the shape in a tile and the shape
  // under it cannot disagree.
  let signupSpark = $derived(signupBuckets.map((b) => b.value));
  let clickSpark = $derived(clickBuckets.map((b) => b.value));
  let redemptionSpark = $derived(redemptionBuckets.map((b) => b.value));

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

  // Cumulative new reviews across the window, when there are any to draw.
  // Empty in every other `reviewChartState` — a sparkline with nothing behind
  // it renders nothing, which is the right answer beside a "—".
  let reviewSpark = $derived(reviewChart.buckets.map((b) => b.value));

  /**
   * Signups by source over the selected range: the restaurant's own tables and
   * each partner code, summed with the same buckets as the signups tile's
   * sparkline, so the table and the tile cannot disagree about a range
   * (decisions.md §53). "Used" is by the day the guest joined — of the guests
   * who came from here in this range, how many have used their gift.
   *
   * Empty, and not drawn, for a restaurant with no partner codes.
   */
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

<!--
  One control, above everything it scopes. Not one per card: two charts on
  different windows invite the reader to compare them anyway, and then the
  comparison is wrong.
-->
<div use:reveal class="mt-8 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div>
    <h2 class="font-display text-xl font-semibold tracking-tight">How it's going</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      The big numbers are all-time. Everything else — the changes, the shapes, the charts — follows
      the range you pick.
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

<!-- Five tiles when the restaurant has both doors: two columns from `sm`
     leaves one orphan, so the row goes to five across from `xl`, where each
     tile still has room for its sparkline. Four tiles keep the 2×2. -->
<div class={['mt-4 grid gap-4 sm:grid-cols-2', tileCount === 5 && 'xl:grid-cols-5']}>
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
  {#if showClicks}
    <div use:reveal={60}>
      <StatTile
        icon={MousePointerClickIcon}
        label="Link clicks"
        value={num.format(stats.clicked)}
        delta={clickDelta}
        previousLabel={range.previousLabel}
        deltaFormat={(n) => num.format(n)}
        sub="Welcome-offer guests who opened their ordering link"
        spark={clickSpark}
        color="var(--chart-1)"
      />
    </div>
  {/if}
  {#if showRedemptions}
    <div use:reveal={90}>
      <StatTile
        icon={StoreIcon}
        label="In-store redemptions"
        value={num.format(stats.redeemed)}
        delta={redemptionDelta}
        previousLabel={range.previousLabel}
        deltaFormat={(n) => num.format(n)}
        sub="Welcome-offer guests who showed their gift to staff"
        spark={redemptionSpark}
        color="var(--chart-5)"
      />
    </div>
  {/if}
  <div use:reveal={120}>
    <StatTile
      icon={PercentIcon}
      label={rate.label}
      value={rate.value === null ? '—' : pct.format(rate.value)}
      sub={rate.value === null
        ? 'No welcome offers sent yet'
        : `${num.format(rate.count)} of ${num.format(stats.issued)} welcome offers ${rate.how}`}
      meter={rate.value}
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

<!-- One flow chart per door, then the reviews. Three across from `xl` when
     there are three; two columns otherwise. -->
<div class={['mt-4 grid gap-4 lg:grid-cols-2', showClicks && showRedemptions && 'xl:grid-cols-3']}>
  {#if showClicks}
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
  {/if}

  {#if showRedemptions}
    <div use:reveal={30}>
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

  <div use:reveal={60}>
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
  <!-- A table, not a chart: the chart ramp is one hue, and a series per partner
       would need colours from outside it that nobody has validated. -->
  <section use:reveal class="mt-4 rounded-xl border bg-card p-5">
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
