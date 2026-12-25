<script lang="ts">
  import { formatCount } from '#lib/format.js';
  import { USE_WORDING } from '#lib/redemption.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { reviewChart } from '#lib/dashboard/reviews.js';
  import type { Range } from '#lib/dashboard/series.js';
  import type { DashboardStats } from '#lib/dashboard/stats.js';
  import TrendCard from './trend-card.svelte';

  /** Net new Google reviews across the range, or why there is nothing to chart. */
  let { stats, range }: { stats: DashboardStats; range: Range } = $props();

  // The restaurant's calendar, whatever zone the owner reads from.
  let date = $derived(
    zonedDateFormat(stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' }),
  );

  let chart = $derived(
    reviewChart({
      today: stats.today,
      range,
      points: stats.history.reviews,
      baseline: stats.history.reviewBaseline,
      hasReadings: stats.reviews !== null,
    }),
  );

  let empty = $derived.by(() => {
    const r = stats.reviews;
    switch (chart.kind) {
      case 'chart':
        return { title: '', description: '' };
      case 'no-baseline':
        return {
          title: `Not enough history for ${range.days} days yet`,
          description: r
            ? `Counting since ${date.format(r.since)}. Try a shorter range, or check back as the record builds up.`
            : '',
        };
      case 'no-change':
        return {
          title: `No new reviews in the last ${range.days} days`,
          description: r
            ? `You’re holding at ${formatCount(r.current)}. A review request follows a day or two after a guest ${USE_WORDING[stats.redemption].engagement}.`
            : '',
        };
      default:
        return {
          title: 'No review counts yet',
          description: stats.hasPlaceId
            ? 'Your Google reviews are counted within a day.'
            : 'Once your Google listing is connected, your reviews are counted here.',
        };
    }
  });
</script>

<TrendCard
  title="New Google reviews"
  description="Gained in the last {range.label}"
  form="area"
  buckets={chart.kind === 'chart' ? chart.buckets : []}
  grain={range.grain}
  color="var(--chart-3)"
  seriesLabel="New reviews"
  emptyTitle={empty.title}
  emptyDescription={empty.description}
>
  {#snippet footer()}
    {#if stats.reviews}
      <p class="text-xs text-muted-foreground tabular-nums">
        {formatCount(stats.reviews.current)} total · started at
        {formatCount(stats.reviews.start)}{#if stats.reviews.rating !== null}
          &nbsp;· {stats.reviews.rating} average
        {/if}
        · as of {date.format(stats.reviews.updatedAt)}
      </p>
    {/if}
  {/snippet}
</TrendCard>
