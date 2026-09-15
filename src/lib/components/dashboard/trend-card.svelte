<script lang="ts">
  import { AreaChart, BarChart } from 'layerchart';
  import type { Snippet } from 'svelte';
  import * as Card from '$lib/components/ui/card';
  import * as Chart from '$lib/components/ui/chart';
  import * as Empty from '$lib/components/ui/empty';
  import { keyFormat, niceTop, tickKeys, type Bucket, type Grain } from '$lib/dashboard/series';

  /**
   * A chart card: a title, the plot, and a table saying the same thing.
   *
   * ## Why the two forms differ
   *
   * A **flow** — money taken in a week — is a set of separate amounts, so it gets
   * bars: each one is its own period and the gaps between them are the point. A
   * **level** that accumulates gets an area, because the space under the line is
   * the total and is worth filling.
   *
   * Bars plot against a band scale, whose domain must be the day *strings*: a band
   * scale keys its domain through `toString()`, so `Date` objects work only by
   * accident of how they stringify. The area chart keeps real `Date`s, because it
   * wants a time scale that spaces points by how far apart they truly are.
   *
   * ## The table is not a courtesy
   *
   * Everything in the tooltip is also in `View as table`. A value reachable only
   * by hovering is unreachable by keyboard, on touch, and to a screen reader — the
   * chart is the fast way to read the numbers, never the only way.
   */
  let {
    title,
    description,
    form,
    buckets,
    grain,
    /** The series' colour. Must clear 3:1 against the card in both modes. */
    color,
    seriesLabel,
    /** Renders a value in full, for the tooltip and the table. */
    format,
    /** Renders an axis tick — usually the compact form of `format`. */
    axisFormat = format,
    /** Floor for the y-axis maximum, so a small series gets whole-number ticks. */
    minMax = 4,
    footer,
    /**
     * Whether to show the empty state instead of the plot.
     *
     * An explicit flag, because "no buckets" and "nothing to show" are not the
     * same question for a flow. A revenue series always *has* buckets — a
     * quiet month is thirty real zeroes — so left to infer it from the array
     * this never fired and a restaurant with no redemptions at all got an empty
     * $0 axis where the explanation should have been. Only the caller knows
     * whether the zeroes mean "nothing yet" or "nothing this month".
     */
    empty = buckets.length === 0,
    /** Shown instead of the plot when there is nothing yet worth drawing. */
    emptyTitle,
    emptyDescription
  }: {
    title: string;
    description?: string;
    form: 'bar' | 'area';
    buckets: Bucket[];
    grain: Grain;
    color: string;
    seriesLabel: string;
    format: (value: number) => string;
    axisFormat?: (value: number) => string;
    minMax?: number;
    footer?: Snippet;
    empty?: boolean;
    emptyTitle?: string;
    emptyDescription?: string;
  } = $props();

  let labels = $derived(keyFormat(grain));

  // The band scale needs a string key; the time scale needs the Date. Both are
  // already on the bucket, so each chart takes the one it can use.
  let points = $derived(buckets.map((b) => ({ key: b.start, date: b.date, value: b.value })));

  let config = $derived({ value: { label: seriesLabel, color } } satisfies Chart.ChartConfig);

  // A labelled gridline at the top of the plot, so the tallest mark has
  // something to be read against. See `niceTop`.
  let top = $derived(niceTop(Math.max(...buckets.map((b) => b.value), 0), minMax));

  /**
   * Room below zero, but only when the data goes there.
   *
   * A review count really can fall — a guest deletes their review — and with the
   * axis floored at zero that period would be drawn below the plot and clipped
   * out of sight. Anchoring at zero the rest of the time is what keeps bar
   * heights comparable, so the floor moves only when it has to.
   */
  let bottom = $derived.by(() => {
    const low = Math.min(...buckets.map((b) => b.value), 0);
    return low < 0 ? -niceTop(-low) : 0;
  });
</script>

<!--
  The tooltip's own renderer prints `value.toLocaleString()`, which would show
  revenue as a bare number of dollars. This replaces the row so the value wears
  the same formatting as the axis and the table — and keys the series with a
  short stroke of its colour, rather than the swatch a legend would use.
-->
{#snippet tooltipRow({ value, name }: { value: unknown; name: string })}
  <div class="flex flex-1 items-center justify-between gap-3 leading-none">
    <span class="flex items-center gap-1.5 text-muted-foreground">
      <span class="h-2.5 w-[3px] shrink-0 rounded-[2px]" style="background-color: {color}"></span>
      {name}
    </span>
    <span class="font-mono font-medium text-foreground tabular-nums">
      {format(Number(value))}
    </span>
  </div>
{/snippet}

<Card.Root class="h-full gap-3">
  <Card.Header>
    <!-- The series' colour, stated once beside the title. The same stroke the
         tooltip keys its row with and the same slot the matching stat tile
         wears, so the pairing is legible without reading either heading. -->
    <div class="flex items-center gap-2">
      <span
        class="h-4 w-[3px] shrink-0 rounded-full"
        style="background-color: {color}"
        aria-hidden="true"
      ></span>
      <!-- A card title, so the sans: the display serif is kept for page and
           section titles, which is the one rule that lets the two tell apart. -->
      <Card.Title class="text-sm font-semibold">{title}</Card.Title>
    </div>
    {#if description}
      <Card.Description class="leading-relaxed">{description}</Card.Description>
    {/if}
  </Card.Header>
  <Card.Content class="flex flex-col gap-3">
    {#if empty}
      <Empty.Root class="border-none py-6">
        <Empty.Header>
          <Empty.Title class="text-sm">{emptyTitle}</Empty.Title>
          {#if emptyDescription}
            <Empty.Description>{emptyDescription}</Empty.Description>
          {/if}
        </Empty.Header>
      </Empty.Root>
    {:else}
      <!--
        A fixed height, sized to include the x-axis band rather than only the
        plot — the alternative is a card that grows a nested scrollbar for its
        own axis labels. It also holds the space through hydration, since
        LayerChart draws nothing server-side.

        `min-w-0` is load-bearing. The container is a flex row, so its child's
        default `min-width: auto` stops it shrinking below the width of the SVG
        already inside it: narrow the window and the plot keeps its old size
        while the card closes around it, and the card gets a sideways scrollbar.
        Fresh loads at that width are fine, which is exactly why it is easy to
        miss.
      -->
      <Chart.Container {config} class="aspect-auto h-[190px] w-full min-w-0">
        {#if form === 'bar'}
          <BarChart
            data={points}
            x="key"
            y="value"
            yDomain={[bottom, top]}
            series={[{ key: 'value', label: seriesLabel, color: 'var(--color-value)' }]}
            grid={{ y: true }}
            rule={false}
            props={{
              xAxis: {
                format: labels.tick,
                // LayerChart labels every slot of a band scale unless told
                // otherwise, so thirty daily bars arrive as thirty overlapping
                // dates. Thinned against the scale's own range, so the same
                // chart is legible in a half-width card and on a phone.
                ticks: (scale) => {
                  const [from, to] = scale.range();
                  return tickKeys(scale.domain() as string[], Math.abs(to - from));
                }
              },
              yAxis: { format: axisFormat, ticks: 4 },
              bars: { strokeWidth: 0 }
            }}
          >
            {#snippet tooltip()}
              <Chart.Tooltip
                labelFormatter={(day) => labels.full(String(day))}
                formatter={tooltipRow}
              />
            {/snippet}
          </BarChart>
        {:else}
          <AreaChart
            data={points}
            x="date"
            y="value"
            yDomain={[bottom, top]}
            series={[{ key: 'value', label: seriesLabel, color: 'var(--color-value)' }]}
            grid={{ y: true }}
            rule={false}
            props={{
              xAxis: { format: (date: Date) => labels.tick(date.toISOString().slice(0, 10)) },
              yAxis: { format: axisFormat, ticks: 4 },
              // A wash under a 2px line: the fill carries the total without
              // turning into a saturated block. `fillOpacity` and not
              // `fill-opacity` — LayerChart's own default is the camelCase prop,
              // and the hyphenated spelling lands beside it rather than over it,
              // leaving the default 0.3 in place.
              area: { line: { class: 'stroke-2' }, fillOpacity: 0.15 }
            }}
          >
            {#snippet tooltip()}
              <Chart.Tooltip
                labelFormatter={(date) => labels.full(new Date(date).toISOString().slice(0, 10))}
                formatter={tooltipRow}
              />
            {/snippet}
          </AreaChart>
        {/if}
      </Chart.Container>

      <details class="group">
        <!-- Drawn as a small outline button rather than a 12px underlined
             word: it is the only keyboard- and touch-reachable form of the
             chart's numbers, so it has to look like something you can press. -->
        <summary
          class="inline-flex h-8 w-fit cursor-pointer list-none items-center rounded-lg border bg-background px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none group-open:text-foreground"
        >
          View as table
        </summary>
        <div class="mt-2 max-h-48 overflow-y-auto">
          <table class="w-full text-xs tabular-nums">
            <caption class="sr-only">{title}, {seriesLabel} by period</caption>
            <thead class="sticky top-0 bg-card text-muted-foreground">
              <tr class="border-b">
                <th scope="col" class="py-1 text-start font-medium">Period</th>
                <th scope="col" class="py-1 text-end font-medium">{seriesLabel}</th>
              </tr>
            </thead>
            <tbody>
              {#each buckets as bucket (bucket.start)}
                <tr class="border-b border-border/50 last:border-0">
                  <th scope="row" class="py-1 text-start font-normal text-muted-foreground">
                    {labels.full(bucket.start)}
                  </th>
                  <td class="py-1 text-end">{format(bucket.value)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </details>
    {/if}

    {@render footer?.()}
  </Card.Content>
</Card.Root>
