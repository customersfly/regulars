<script lang="ts">
  import { cn, type WithElementRef } from '#lib/utils.js';
  import ChartStyle from './chart-style.svelte';
  import { setChartContext, type ChartConfig } from './chart-utils.js';
  import type { HTMLAttributes } from 'svelte/elements';

  const uid = $props.id();

  let {
    ref = $bindable(null),
    id = uid,
    class: className,
    children,
    config,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> & {
    config: ChartConfig;
  } = $props();

  const chartId = $derived(`chart-${id || uid.replace(/:/g, '')}`);

  setChartContext({
    get config() {
      return config;
    },
  });
</script>

<div
  bind:this={ref}
  data-chart={chartId}
  data-slot="chart"
  class={cn(
    'flex aspect-video justify-center overflow-visible text-xs',
    // layerchart overrides
    '[&_.lc-highlight-point]:stroke-transparent',
    '[&_.lc-line]:stroke-border/50',

    // hide the line intersecting the hovered point
    '[&_.lc-highlight-line]:stroke-0',

    // keep the other series' opacity when hovering a stacked series
    '[&_.lc-area-path]:opacity-100 [&_.lc-highlight-line]:opacity-100 [&_.lc-highlight-point]:opacity-100 [&_.lc-spline-path]:opacity-100 [&_.lc-text]:text-xs [&_.lc-text-svg]:overflow-visible',

    // no tick marks, instead of disabling `tickMarks` on every axis
    '[&_.lc-axis-tick]:stroke-0',

    // no axis rule: a grid line is already there, and the rule overlaps the marks
    '[&_.lc-rule-x-line:not(.lc-grid-x-rule)]:stroke-0 [&_.lc-rule-y-line:not(.lc-grid-y-rule)]:stroke-0',
    '[&_.lc-grid-x-radial-circle]:stroke-border [&_.lc-grid-x-radial-line]:stroke-border',
    '[&_.lc-grid-y-radial-circle]:stroke-border [&_.lc-grid-y-radial-line]:stroke-border',

    // Legend adjustments
    '[&_.lc-legend-swatch-button]:items-center [&_.lc-legend-swatch-button]:gap-1.5',
    '[&_.lc-legend-swatch-group]:items-center [&_.lc-legend-swatch-group]:gap-4',
    '[&_.lc-legend-swatch]:size-2.5 [&_.lc-legend-swatch]:rounded-[2px]',

    // Labels
    '[&_.lc-labels-text:not([fill])]:fill-foreground [&_text]:stroke-transparent',

    // Tick labels on th x/y axes
    '[&_.lc-axis-tick-label]:fill-muted-foreground [&_.lc-axis-tick-label]:font-normal',
    '[&_.lc-tooltip-rects-g]:fill-transparent',
    '[&_.lc-layout-svg-g]:fill-transparent',
    '[&_.lc-root-container]:w-full',
    className,
  )}
  {...restProps}
>
  <ChartStyle id={chartId} {config} />
  {@render children?.()}
</div>
