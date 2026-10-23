<script lang="ts">
  import { AreaChart, BarChart } from 'layerchart';
  import type { Snippet } from 'svelte';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Chart from '#lib/components/ui/chart/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import { formatCount } from '#lib/format.js';
  import {
    dayFormat,
    formatDay,
    niceTop,
    tickKeys,
    type Bucket,
    type Grain
  } from '#lib/dashboard/series.js';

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
    footer,
    /** An explicit flag: a quiet month is thirty real zeroes, and only the caller knows whether they mean "nothing yet". */
    empty = buckets.length === 0,
    /** Shown instead of the plot when there is nothing yet worth drawing. */
    emptyTitle,
    emptyDescription,
    /** The title's place in the page outline: 3 under a section's `h2`. */
    level = 3,
    /** The plot grows to fill a card stretched to its row, rather than leaving a hole under it. */
    fill = false
  }: {
    title: string;
    /** A sentence, or a snippet when part of it shows at one width only. */
    description?: string | Snippet;
    form: 'bar' | 'area';
    buckets: Bucket[];
    grain: Grain;
    color: string;
    seriesLabel: string;
    footer?: Snippet;
    empty?: boolean;
    emptyTitle?: string;
    emptyDescription?: string;
    level?: 2 | 3 | 4;
    fill?: boolean;
  } = $props();

  const uid = $props.id();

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
    <Card.Title {level}>{title}</Card.Title>
    {#if description}
      <Card.Description class="leading-relaxed text-pretty sm:max-w-[52%] sm:text-end">
        {#if typeof description === 'function'}{@render description()}{:else}{description}{/if}
      </Card.Description>
    {/if}
  </Card.Header>
  <Card.Content class={['flex flex-col gap-3', fill && 'flex-1']}>
    {#if empty}
      <Empty.Root class="border-none py-6">
        <Empty.Header>
          <Empty.Title>{emptyTitle}</Empty.Title>
          {#if emptyDescription}
            <Empty.Description>{emptyDescription}</Empty.Description>
          {/if}
        </Empty.Header>
      </Empty.Root>
    {:else}
      <!-- The fixed height includes the x-axis band and holds the space through
           hydration. `min-w-0` is load-bearing: without it the plot cannot
           shrink below the SVG already inside it when the window narrows. -->
      <Chart.Container
        {config}
        class={['aspect-auto w-full min-w-0', fill ? 'min-h-[190px] flex-1' : 'h-[190px]']}
      >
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
              xAxis: {
                format: (date: Date) => labels.tick(formatDay(date)),
                // Thinned like the bars, or a label every other day runs into the next.
                ticks: (scale: { range: () => number[] }) => {
                  const [from, to] = scale.range();
                  const keep = new Set(
                    tickKeys(
                      points.map((p) => p.key),
                      Math.abs(to - from)
                    )
                  );
                  return points.filter((p) => keep.has(p.key)).map((p) => p.date);
                }
              },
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
          class="-ml-2.5 inline-flex h-8 w-fit cursor-pointer list-none items-center rounded-xl px-2.5 text-sm font-medium text-muted-foreground transition-colors group-open:text-foreground hover:bg-muted hover:text-foreground"
        >
          View as table
        </summary>
        <!-- The header sticks while the rows scroll, so it needs the card's own fill.
             This box is the one scroller (the table's own container is told not to
             be one, or the header would stick to it), and a named region a keyboard
             can reach and scroll. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="mt-2 max-h-48 overflow-y-auto rounded-xl *:data-[slot=table-container]:overflow-visible"
          role="region"
          aria-labelledby="{uid}-caption"
          tabindex="0"
        >
          <Table.Root class="text-xs tabular-nums">
            <Table.Caption id="{uid}-caption" class="sr-only"
              >{title}, {seriesLabel} by period</Table.Caption
            >
            <Table.Header class="sticky top-0 bg-card [&_tr]:border-muted">
              <Table.Row>
                <Table.Head class="px-0 py-1">Period</Table.Head>
                <Table.Head class="px-0 py-1 text-end">{seriesLabel}</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {#each buckets as bucket (bucket.start)}
                <Table.Row class="border-muted hover:bg-transparent">
                  <Table.Head
                    scope="row"
                    class="px-0 py-1 font-normal whitespace-normal text-muted-foreground"
                  >
                    {labels.full(bucket.start)}
                  </Table.Head>
                  <Table.Cell class="px-0 py-1 text-end align-middle"
                    >{formatCount(bucket.value)}</Table.Cell
                  >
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
