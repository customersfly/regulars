<script lang="ts">
  import { AreaChart, BarChart } from 'layerchart';
  import type { Snippet } from 'svelte';
  import * as Card from '$lib/components/ui/card';
  import * as Chart from '$lib/components/ui/chart';
  import * as Empty from '$lib/components/ui/empty';
  import { keyFormat, niceTop, tickKeys, type Bucket, type Grain } from '$lib/dashboard/series';

  /**
   * A chart card: a title, the plot, and a table saying the same thing. The
   * table is not a courtesy: a value reachable only by hovering is unreachable
   * by keyboard, on touch and to a screen reader.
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
    /** An explicit flag: a quiet month is thirty real zeroes, and only the caller knows whether they mean "nothing yet". */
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

  // The band scale keys its domain through `toString()`, so bars take the day
  // string; the area chart keeps the real Date for its time scale.
  let points = $derived(buckets.map((b) => ({ key: b.start, date: b.date, value: b.value })));

  let config = $derived({ value: { label: seriesLabel, color } } satisfies Chart.ChartConfig);

  let top = $derived(niceTop(Math.max(...buckets.map((b) => b.value), 0), minMax));

  // Room below zero only when the data goes there: a review count can fall,
  // and a floor pinned at zero would clip that period out of sight.
  let bottom = $derived.by(() => {
    const low = Math.min(...buckets.map((b) => b.value), 0);
    return low < 0 ? -niceTop(-low) : 0;
  });
</script>

<!-- The tooltip's own renderer prints `value.toLocaleString()`; this applies `format` instead. -->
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

<Card.Root class="h-full gap-3 ring-0 shadow-hard">
  <!-- Title and caption share a baseline on a wide card and stack on a narrow
       one; the plot below carries the series colour, so nothing here repeats it. -->
  <Card.Header
    class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
  >
    <Card.Title class="text-lg font-bold">{title}</Card.Title>
    {#if description}
      <Card.Description class="leading-relaxed sm:max-w-[52%] sm:text-end">
        {description}
      </Card.Description>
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
      <!-- The fixed height includes the x-axis band and holds the space through
           hydration. `min-w-0` is load-bearing: without it the plot cannot
           shrink below the SVG already inside it when the window narrows. -->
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
                // otherwise; thinned against the scale's own range.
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
              // `fillOpacity`, not `fill-opacity`: the hyphenated spelling lands
              // beside LayerChart's camelCase default rather than over it.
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
        <summary
          class="-ml-2.5 inline-flex h-8 w-fit cursor-pointer list-none items-center rounded-[0.625rem] px-2.5 text-sm font-medium text-muted-foreground transition-colors group-open:text-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          View as table
        </summary>
        <div class="mt-2 max-h-48 overflow-y-auto">
          <table class="w-full text-xs tabular-nums">
            <caption class="sr-only">{title}, {seriesLabel} by period</caption>
            <thead class="sticky top-0 bg-card text-muted-foreground">
              <tr class="border-b-2 border-muted">
                <th scope="col" class="py-1 text-start font-bold">Period</th>
                <th scope="col" class="py-1 text-end font-bold">{seriesLabel}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-muted">
              {#each buckets as bucket (bucket.start)}
                <tr>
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
