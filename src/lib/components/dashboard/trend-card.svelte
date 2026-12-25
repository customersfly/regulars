<script lang="ts">
  import { AreaChart, BarChart } from 'layerchart';
  import { onMount, type Snippet } from 'svelte';
  import { formatCount } from '#lib/format.js';
  import {
    dayFormat,
    niceTop,
    parseDay,
    tickKeys,
    type Bucket,
    type Grain,
  } from '#lib/dashboard/series.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Chart from '#lib/components/ui/chart/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Table from '#lib/components/ui/table/index.js';

  /**
   * A chart card: a title, the plot, and a table saying the same. The table is not a
   * courtesy: a value reachable only by hovering is out of reach of a keyboard, a touch
   * screen and a screen reader.
   */
  let {
    title,
    description,
    form,
    buckets,
    grain,
    color,
    seriesLabel,
    footer,
    empty = buckets.length === 0,
    emptyTitle,
    emptyDescription,
    fill = false,
  }: {
    title: string;
    /** A sentence, or a snippet when part of it shows at one width only. */
    description?: string | Snippet;
    /** Bars for a flow, an area for a level. */
    form: 'bar' | 'area';
    buckets: readonly Bucket[];
    grain: Grain;
    /** A `--chart-*` slot: each clears 3:1 on the card in both modes. */
    color: string;
    seriesLabel: string;
    footer?: Snippet;
    /** Explicit: a quiet month is thirty real zeroes, and only the caller knows if they mean "nothing yet". */
    empty?: boolean;
    emptyTitle?: string;
    emptyDescription?: string;
    /** The plot grows to fill a card stretched to its row. */
    fill?: boolean;
  } = $props();

  const uid = $props.id();

  // layerchart draws in the browser only, and hydration does not rebuild the branch the server
  // skipped: the plot would stay blank until something else changed. So it mounts after hydration.
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });

  let labels = $derived(dayFormat(grain));
  // A band scale keys its domain by string, so bars take the day; the area keeps a Date.
  let points = $derived(
    buckets.map((b) => ({ key: b.start, date: parseDay(b.start), value: b.value })),
  );
  let config = $derived({ value: { label: seriesLabel, color } } satisfies Chart.ChartConfig);
  // Floored at 4, so a quiet series still gets whole-number ticks.
  let top = $derived(niceTop(Math.max(...buckets.map((b) => b.value), 0), 4));
  // Below zero only when the data goes there: a review count can fall.
  let bottom = $derived.by(() => {
    const low = Math.min(...buckets.map((b) => b.value), 0);
    return low < 0 ? -niceTop(-low) : 0;
  });

  const thinned = (width: number) =>
    new Set(
      tickKeys(
        points.map((p) => p.key),
        width,
      ),
    );
  const day = (date: Date) => date.toISOString().slice(0, 10);
</script>

<!-- The tooltip's own renderer prints `toLocaleString()`; this groups like every other figure. -->
{#snippet tooltipRow({ value, name }: { value: unknown; name: string })}
  <div class="flex flex-1 items-center justify-between gap-3 leading-none">
    <span class="flex items-center gap-1.5 text-muted-foreground">
      <span class="h-2.5 w-[3px] shrink-0 rounded-[2px]" style:background-color={color}></span>
      {name}
    </span>
    <span class="font-mono font-medium text-foreground tabular-nums">
      {formatCount(Number(value))}
    </span>
  </div>
{/snippet}

<Card.Root class="h-full gap-3">
  <Card.Header
    class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
  >
    <Card.Title level={3}>{title}</Card.Title>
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
          {#if emptyDescription}<Empty.Description>{emptyDescription}</Empty.Description>{/if}
        </Empty.Header>
      </Empty.Root>
    {:else}
      <!-- The fixed height holds the space through hydration; `min-w-0` lets the plot shrink
           below the SVG already inside it when the window narrows. -->
      <Chart.Container
        {config}
        class={['aspect-auto w-full min-w-0', fill ? 'min-h-[190px] flex-1' : 'h-[190px]']}
      >
        {#if !mounted}
          <!-- held open by the container's height -->
        {:else if form === 'bar'}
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
                ticks: (scale: { range: () => number[]; domain: () => unknown[] }) => {
                  const [from, to] = scale.range();
                  return tickKeys(scale.domain() as string[], Math.abs(to - from));
                },
              },
              yAxis: { format: formatCount, ticks: 4 },
              bars: { strokeWidth: 0 },
            }}
          >
            {#snippet tooltip()}
              <Chart.Tooltip
                labelFormatter={(key) => labels.full(String(key))}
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
            // Keeps the first date's label clear of the y axis's zero.
            xPadding={[20, 20]}
            series={[{ key: 'value', label: seriesLabel, color: 'var(--color-value)' }]}
            grid={{ y: true }}
            rule={false}
            props={{
              xAxis: {
                format: (date: Date) => labels.tick(day(date)),
                ticks: (scale: { range: () => number[] }) => {
                  const [from, to] = scale.range();
                  const keep = thinned(Math.abs(to - from));
                  return points.filter((p) => keep.has(p.key)).map((p) => p.date);
                },
              },
              yAxis: { format: formatCount, ticks: 4 },
              // `fillOpacity`: the hyphenated spelling lands beside the default, not over it.
              area: { line: { class: 'stroke-2' }, fillOpacity: 0.15 },
            }}
          >
            {#snippet tooltip()}
              <Chart.Tooltip
                labelFormatter={(date) => labels.full(day(new Date(date)))}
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
        <!-- The one scroller, and a named region a keyboard can reach; the header sticks to it. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="mt-2 max-h-48 overflow-y-auto rounded-xl *:data-[slot=table-container]:overflow-visible"
          role="region"
          aria-labelledby="{uid}-caption"
          tabindex="0"
        >
          <Table.Root class="text-xs tabular-nums">
            <Table.Caption id="{uid}-caption" class="sr-only">
              {title}
            </Table.Caption>
            <Table.Header class="sticky top-0 bg-card [&_tr]:border-muted">
              <Table.Row>
                <Table.Head class="px-0 py-1">{grain === 'week' ? 'Week' : 'Day'}</Table.Head>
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
                  <Table.Cell class="px-0 py-1 text-end">{formatCount(bucket.value)}</Table.Cell>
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
