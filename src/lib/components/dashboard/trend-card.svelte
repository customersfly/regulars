<script lang="ts">
  import { AreaChart, BarChart } from 'layerchart';
  import type { Snippet } from 'svelte';
  import * as Card from '$lib/components/ui/card';
  import * as Chart from '$lib/components/ui/chart';
  import * as Empty from '$lib/components/ui/empty';
  import * as Table from '$lib/components/ui/table';
  import { formatCount } from '$lib/format';
  import {
    dayFormat,
    formatDay,
    niceTop,
    tickKeys,
    type Bucket,
    type Grain
  } from '$lib/dashboard/series';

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
    /** More series over the same buckets, as extra columns of the table only. */
    columns = [],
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
    columns?: readonly { label: string; buckets: readonly Bucket[] }[];
    footer?: Snippet;
    empty?: boolean;
    emptyTitle?: string;
    emptyDescription?: string;
  } = $props();

  let labels = $derived(dayFormat(grain));

  // The band scale keys its domain through `toString()`, so bars take the day
  // string; the area chart keeps the real Date for its time scale.
  let points = $derived(buckets.map((b) => ({ key: b.start, date: b.date, value: b.value })));

  let config = $derived({ value: { label: seriesLabel, color } } satisfies Chart.ChartConfig);

  // Floored at 4, so a quiet series still gets whole-number ticks.
  let top = $derived(niceTop(Math.max(...buckets.map((b) => b.value), 0), 4));

  // Room below zero only when the data goes there: a review count can fall,
  // and a floor pinned at zero would clip that period out of sight.
  let bottom = $derived.by(() => {
    const low = Math.min(...buckets.map((b) => b.value), 0);
    return low < 0 ? -niceTop(-low) : 0;
  });
</script>

<!-- The tooltip's own renderer prints `value.toLocaleString()`; this groups it like every other figure. -->
{#snippet tooltipRow({ value, name }: { value: unknown; name: string })}
  <div class="flex flex-1 items-center justify-between gap-3 leading-none">
    <span class="flex items-center gap-1.5 text-muted-foreground">
      <span class="h-2.5 w-[3px] shrink-0 rounded-[2px]" style="background-color: {color}"></span>
      {name}
    </span>
    <span class="font-mono font-medium text-foreground tabular-nums">
      {formatCount(Number(value))}
    </span>
  </div>
{/snippet}

<Card.Root class="h-full gap-3">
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
              yAxis: { format: formatCount, ticks: 4 },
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
              xAxis: { format: (date: Date) => labels.tick(formatDay(date)) },
              yAxis: { format: formatCount, ticks: 4 },
              // `fillOpacity`, not `fill-opacity`: the hyphenated spelling lands
              // beside LayerChart's camelCase default rather than over it.
              area: { line: { class: 'stroke-2' }, fillOpacity: 0.15 }
            }}
          >
            {#snippet tooltip()}
              <Chart.Tooltip
                labelFormatter={(date) => labels.full(formatDay(new Date(date)))}
                formatter={tooltipRow}
              />
            {/snippet}
          </AreaChart>
        {/if}
      </Chart.Container>

      <details class="group">
        <summary
          class="-ml-2.5 inline-flex h-8 w-fit cursor-pointer list-none items-center rounded-xl px-2.5 text-sm font-medium text-muted-foreground transition-colors group-open:text-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          View as table
        </summary>
        <!-- The header sticks while the rows scroll, so it needs the card's own fill. -->
        <div class="mt-2 max-h-56 overflow-y-auto">
          <Table.Root class="tabular-nums">
            <Table.Caption class="sr-only">{title}, by period</Table.Caption>
            <Table.Header class="sticky top-0 bg-card">
              <Table.Row>
                <Table.Head>Period</Table.Head>
                <Table.Head class="text-end">{seriesLabel}</Table.Head>
                {#each columns as column (column.label)}
                  <Table.Head class="text-end">{column.label}</Table.Head>
                {/each}
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {#each buckets as bucket, i (bucket.start)}
                <Table.Row>
                  <Table.Cell>{labels.full(bucket.start)}</Table.Cell>
                  <Table.Cell class="text-end">{formatCount(bucket.value)}</Table.Cell>
                  {#each columns as column (column.label)}
                    <Table.Cell class="text-end"
                      >{formatCount(column.buckets[i]?.value ?? 0)}</Table.Cell
                    >
                  {/each}
                </Table.Row>
              {/each}
            </Table.Body>
          </Table.Root>
        </div>
      </details>
    {/if}

    {@render footer?.()}
  </Card.Content>
</Card.Root>
