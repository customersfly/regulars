<script lang="ts">
  /**
   * The shape of a number, under the number itself.
   *
   * A headline figure and a delta say where a restaurant stands and which way
   * it moved; neither says whether it got there steadily or in one Saturday.
   * That is what this draws — the same window the delta compares, at the size
   * of a line of text.
   *
   * ## It is decoration, and says so
   *
   * `aria-hidden`, with no tooltip and no hit target. Every value in here is
   * already stated in full by the tile's own text and by the chart below,
   * whose `View as table` is the reachable form. A sparkline that invited
   * interaction would be a third rendering of the same series and the only one
   * a keyboard could not reach; this one is a texture behind a number, which is
   * the honest thing for it to be.
   *
   * ## No scale, deliberately
   *
   * It carries no axis and no zero line, so it can only be read as a shape.
   * That is the point of the size: at 40 pixels tall a labelled axis would be a
   * claim the drawing cannot support. `TrendCard` below is where the same
   * series is drawn to be *read*.
   */
  let {
    values,
    /** Bars for a flow — separate days that are added up. Line for a level. */
    form = 'bar',
    /** Must clear 3:1 against the card, like every other series colour. */
    color = 'var(--chart-1)',
    class: className = ''
  }: {
    values: readonly number[];
    form?: 'bar' | 'line';
    color?: string;
    class?: string;
  } = $props();

  // A fixed drawing box stretched to whatever width the tile gives it.
  // `preserveAspectRatio="none"` is what allows that, and is why bars are
  // plain rectangles (a rounded corner would stretch into an ellipse) and the
  // line carries `vector-effect="non-scaling-stroke"` (or it would thin out).
  const W = 100;
  const H = 32;

  // A flat series is drawn along the floor rather than halfway up: a
  // restaurant with thirty zero days has a quiet month, not an average one.
  let top = $derived(Math.max(...values, 0) || 1);
  let bottom = $derived(Math.min(...values, 0));
  let span = $derived(top - bottom || 1);

  let y = $derived((v: number) => H - ((v - bottom) / span) * H);
  let x = $derived((i: number) => (values.length < 2 ? 0 : (i / (values.length - 1)) * W));

  // Every bar gets a hairline even at zero, so a run of quiet days reads as
  // days that happened rather than as missing data.
  let barWidth = $derived(values.length ? Math.max(W / values.length - 0.6, 0.6) : 0);

  let line = $derived(values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' '));
  let area = $derived(values.length ? `${line} L${W},${H} L0,${H} Z` : '');

  // Unique per instance: two sparklines on one page would otherwise share a
  // gradient id, and the second would paint with the first one's colour.
  // `$props.id()` rather than a random string because it is the same value on
  // the server and in the browser — a random one changes at hydration, which
  // is a `url(#…)` pointing at a gradient that no longer exists.
  const uid = $props.id();
  const gradient = `spark-${uid}`;
</script>

{#if values.length}
  <svg
    viewBox="0 0 {W} {H}"
    preserveAspectRatio="none"
    class="h-8 w-full {className}"
    aria-hidden="true"
    focusable="false"
  >
    {#if form === 'bar'}
      {#each values as value, i (i)}
        {@const height = Math.max(H - y(value), 0.75)}
        <rect
          x={values.length < 2 ? 0 : (i / values.length) * W}
          y={H - height}
          width={barWidth}
          {height}
          fill={color}
          opacity={value === 0 ? 0.25 : 0.75}
        />
      {/each}
    {:else}
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color={color} stop-opacity="0.28" />
          <stop offset="100%" stop-color={color} stop-opacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#{gradient})" />
      <path
        d={line}
        fill="none"
        stroke={color}
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
    {/if}
  </svg>
{/if}
