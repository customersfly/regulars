<script lang="ts">
  import * as Card from '$lib/components/ui/card';
  import Sparkline from './sparkline.svelte';
  import type { Delta } from '$lib/dashboard/series';

  /**
   * One headline number, its delta against a named period, and a sparkline or
   * meter. Each tile owns one slot of the chart ramp, and the chart plotting
   * the same series must use the same slot.
   */
  let {
    label,
    value,
    delta = null,
    /** `total` for a flow's window count, `change` for a level's net movement. */
    deltaKind = 'change',
    /** Names the comparison window, e.g. "previous 30 days". */
    previousLabel,
    /** Renders the delta's magnitude — currency for money, plain counts otherwise. */
    deltaFormat = (n: number) => String(n),
    sub,
    /** The selected window, one value per bucket, for the sparkline. Omitted where a tile has no series. */
    spark,
    sparkForm = 'bar',
    /** A fraction, 0 to 1, drawn as a filled bar: for the tile whose number is itself a ratio. */
    meter,
    /** The tile's slot of the chart ramp. Must clear 3:1 against the card. */
    color = 'var(--chart-1)'
  }: {
    label: string;
    value: string;
    delta?: Delta | null;
    deltaKind?: 'total' | 'change';
    previousLabel?: string;
    deltaFormat?: (n: number) => string;
    sub?: string;
    spark?: readonly number[];
    sparkForm?: 'bar' | 'line';
    meter?: number | null;
    color?: string;
  } = $props();

  const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  // A level (reviews) reports signed net change; a flow (signups, clicks)
  // reports the window's total, which is never signed. A true minus sign, not a hyphen.
  let signed = $derived(
    !delta
      ? ''
      : deltaKind === 'total'
        ? `${deltaFormat(delta.value)} this period`
        : `${delta.value > 0 ? '+' : delta.value < 0 ? '−' : ''}${deltaFormat(Math.abs(delta.value))}`
  );

  // The comparison in words, never as a second signed number that could clash with the first.
  let compared = $derived(
    !delta || delta.ratio === null
      ? ''
      : delta.ratio > 0
        ? `up ${percent.format(delta.ratio)}`
        : delta.ratio < 0
          ? `down ${percent.format(-delta.ratio)}`
          : 'level'
  );

  // A rise gets the accent ink; a fall is muted, not red, since a quiet week is
  // not an error. A flow's total is never negative, so for one of those
  // "rising" is the comparison with the window before.
  let rising = $derived(
    delta !== null &&
      (deltaKind === 'total' ? delta.ratio !== null && delta.ratio > 0 : delta.value > 0)
  );
</script>

<Card.Root class="h-full gap-3">
  <Card.Header class="flex items-center gap-2">
    <span class="size-2 shrink-0 rounded-full" style="background-color: {color}" aria-hidden="true"
    ></span>
    <span class="text-sm font-medium text-muted-foreground">{label}</span>
  </Card.Header>

  <Card.Content class="flex flex-col gap-1.5">
    <p class="font-display text-4xl leading-none font-semibold tracking-tight">{value}</p>
    {#if delta && previousLabel}
      <p class="text-sm text-muted-foreground tabular-nums sm:text-xs">
        <span class={rising ? 'font-medium text-primary-ink' : ''}>
          {signed}{#if compared}&nbsp;· {compared}{/if}
        </span>
        vs {previousLabel}
      </p>
    {/if}
    {#if sub}
      <p class="text-sm leading-relaxed text-muted-foreground sm:text-xs">{sub}</p>
    {/if}
  </Card.Content>

  <!-- The negative margin undoes the card's bottom padding so the drawing bleeds to its edge. -->
  {#if spark?.length}
    <div class="mt-auto -mb-(--card-spacing) pt-2">
      <Sparkline values={spark} form={sparkForm} {color} />
    </div>
  {:else if meter != null}
    <!-- `aria-hidden`: the fraction is already stated as the headline number. -->
    <div class="mt-auto -mb-(--card-spacing) h-1.5 bg-muted pt-0" aria-hidden="true">
      <div
        class="h-full transition-[width] duration-500"
        style="width: {Math.max(0, Math.min(1, meter)) * 100}%; background-color: {color}"
      ></div>
    </div>
  {/if}
</Card.Root>
