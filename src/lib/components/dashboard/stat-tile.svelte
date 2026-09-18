<script lang="ts">
  import * as Card from '$lib/components/ui/card';
  import Sparkline from './sparkline.svelte';
  import type { Delta } from '$lib/dashboard/series';

  /**
   * One headline number, its delta against a named period, and a sparkline or
   * meter. Each tile owns one slot of the chart ramp, and the chart plotting
   * the same series must use the same slot.
   *
   * `lit` is the one tile per screen that takes the lamp: the number the page
   * is about. Everything on it is charcoal, measured at 10.69:1 on the lamp.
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
    color = 'var(--chart-1)',
    /** The screen's one lit tile. */
    lit = false,
    /** Said in place of the number when there is none yet: a ratio with nothing to divide. */
    empty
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
    lit?: boolean;
    empty?: string;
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

  // On the lit tile every drawing is charcoal: the ramp is measured against the card, not the lamp.
  let ink = $derived(lit ? 'var(--primary-foreground)' : color);
</script>

<Card.Root
  class={[
    'h-full gap-3 ring-0 shadow-hard',
    lit && 'bg-primary text-primary-foreground shadow-none'
  ]}
>
  <Card.Header class="flex items-center gap-2">
    {#if !lit}
      <span
        class="size-2 shrink-0 rounded-full"
        style="background-color: {color}"
        aria-hidden="true"
      ></span>
    {/if}
    <span class={['text-sm font-medium', lit ? 'text-primary-foreground' : 'text-muted-foreground']}
      >{label}</span
    >
  </Card.Header>

  <Card.Content class="flex flex-col gap-1.5">
    {#if empty}
      <p
        class={[
          'pt-2 text-lg font-bold',
          lit ? 'text-primary-foreground' : 'text-muted-foreground'
        ]}
      >
        {empty}
      </p>
    {:else}
      <p class="font-display text-5xl">{value}</p>
    {/if}
    {#if delta && previousLabel}
      <p
        class={[
          'text-sm tabular-nums sm:text-xs',
          lit ? 'text-primary-foreground' : 'text-muted-foreground'
        ]}
      >
        <span class={rising && !lit ? 'font-medium text-primary-ink' : rising ? 'font-medium' : ''}>
          {signed}{#if compared}&nbsp;· {compared}{/if}
        </span>
        vs {previousLabel}
      </p>
    {/if}
    {#if sub}
      <p
        class={[
          'text-sm leading-relaxed sm:text-xs',
          lit ? 'text-primary-foreground' : 'text-muted-foreground'
        ]}
      >
        {sub}
      </p>
    {/if}
  </Card.Content>

  <!-- The negative margin undoes the card's bottom padding so the drawing bleeds to its edge. -->
  {#if spark?.length}
    <div class="mt-auto -mb-(--card-spacing) pt-2">
      <Sparkline values={spark} form={sparkForm} color={ink} />
    </div>
  {:else if meter != null}
    <!-- `aria-hidden`: the fraction is already stated as the headline number. -->
    <div
      class={[
        'mt-auto -mb-(--card-spacing) h-1.5 pt-0',
        lit ? 'bg-primary-foreground/15' : 'bg-muted'
      ]}
      aria-hidden="true"
    >
      <div
        class="h-full transition-[width] duration-500"
        style="width: {Math.max(0, Math.min(1, meter)) * 100}%; background-color: {ink}"
      ></div>
    </div>
  {/if}
</Card.Root>
