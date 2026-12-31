<script lang="ts">
  /**
   * The shape of a number, under the number itself. `aria-hidden` with no hit target:
   * the tile states every figure in text. No axis, so it reads only as a shape.
   */
  let {
    values,
    /** Bars for a flow (separate days that add up); a line for a level. */
    form = 'bar',
    /** Must clear 3:1 against the card, like every series colour. */
    color = 'var(--chart-1)',
  }: {
    values: readonly number[];
    form?: 'bar' | 'line';
    color?: string;
  } = $props();

  // A fixed box stretched with `preserveAspectRatio="none"`: bars are plain rects (a
  // rounded corner would stretch into an ellipse) and the line keeps a non-scaling stroke.
  const W = 100;
  const H = 32;

  // Bars stand on zero, since each is an amount. A line is a level with no axis, so it spans its
  // own lowest to highest value: 203 to 212 reads as a climb, not a flat band near the top.
  // A flat series is drawn along the floor rather than halfway up.
  let top = $derived(Math.max(...values));
  let bottom = $derived(form === 'line' ? Math.min(...values) : 0);
  let span = $derived(top - bottom || 1);

  const y = (v: number) => H - ((v - bottom) / span) * H;
  const x = (i: number) => (i / (values.length - 1)) * W;

  // Every bar gets a hairline even at zero, so quiet days do not read as missing data.
  let barWidth = $derived(Math.max(W / values.length - 0.6, 0.6));

  let line = $derived(values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' '));
  let area = $derived(`${line} L${W},${H} L0,${H} Z`);

  // Stable across hydration, so `url(#…)` keeps pointing at the gradient.
  const uid = $props.id();
  const gradient = `spark-${uid}`;
</script>

<svg
  viewBox="0 0 {W} {H}"
  preserveAspectRatio="none"
  class="h-8 w-full"
  aria-hidden="true"
  focusable="false"
>
  {#if form === 'bar'}
    {#each values as value, i (i)}
      {const height = $derived(Math.max(H - y(value), 0.75))}
      <rect
        x={(i / values.length) * W}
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
