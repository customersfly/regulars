<script lang="ts">
  import type { Component } from 'svelte';
  import * as Card from '$lib/components/ui/card';
  import Sparkline from './sparkline.svelte';
  import TrendingDownIcon from '@lucide/svelte/icons/trending-down';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import type { Delta } from '$lib/dashboard/series';

  /**
   * One headline number: what it is, where it stands, which way it is going,
   * and the shape of how it got there.
   *
   * The delta is the reason an owner comes back. It always names the period it
   * compares against, because "+38" on its own is a number without a claim.
   *
   * ## The colour is the tile's identity, not decoration
   *
   * Each tile owns one slot of the amber ramp, carried by the rail at its top,
   * the icon medallion and the sparkline — and the chart below that plots the
   * same series uses the same slot. That is what lets an owner glance from the
   * "Link clicks" tile to the "Link clicks" chart without reading either
   * heading. The ramp is one hue by design (decisions.md §16), so these read as
   * depths of the same colour rather than as a categorical palette; nothing
   * here asks the reader to tell two slots apart.
   */
  let {
    icon,
    label,
    value,
    delta = null,
    /** Names the comparison window, e.g. "previous 30 days". */
    previousLabel,
    /** Renders the delta's magnitude — currency for money, plain counts otherwise. */
    deltaFormat = (n: number) => String(n),
    sub,
    /**
     * The selected window, one value per bucket, for the sparkline. Omitted
     * where a tile has no series behind it — the click-through *rate* is a
     * ratio of two lifetime totals, and drawing the clicks under it would put
     * a shape under a number that shape does not describe.
     */
    spark,
    sparkForm = 'bar',
    /**
     * A fraction, 0 to 1, drawn as a filled bar along the tile's bottom edge.
     *
     * For the tile whose headline number *is* a proportion. It has no series
     * behind it — a rate is two lifetime totals divided, not a thing that
     * happened on days — so a sparkline there would be a shape describing
     * something other than the number above it. The bar describes exactly the
     * number above it, and nothing else.
     */
    meter,
    /** The tile's slot of the chart ramp. Must clear 3:1 against the card. */
    color = 'var(--chart-1)'
  }: {
    /** A Lucide icon — all this needs is that it takes a class and a style. */
    icon: Component<{ class?: string; style?: string }>;
    label: string;
    value: string;
    delta?: Delta | null;
    previousLabel?: string;
    deltaFormat?: (n: number) => string;
    sub?: string;
    spark?: readonly number[];
    sparkForm?: 'bar' | 'line';
    meter?: number | null;
    color?: string;
  } = $props();

  const Icon = $derived(icon);

  const percent = new Intl.NumberFormat('en-US', {
    style: 'percent',
    maximumFractionDigits: 0,
    signDisplay: 'exceptZero'
  });

  // A true minus sign rather than a hyphen: at this size a hyphen next to a
  // digit reads as a dash in the label.
  let signed = $derived(
    delta
      ? `${delta.value > 0 ? '+' : delta.value < 0 ? '−' : ''}${deltaFormat(Math.abs(delta.value))}`
      : ''
  );

  /**
   * A rise gets the accent chip, anything else the quiet one.
   *
   * A decline is stated plainly rather than dressed up: the point of the tile is
   * to be worth trusting on the days it has bad news, or it is worth nothing on
   * the days it has good news. Which is also why a fall is muted rather than
   * red — a quiet week is not an error, and the one red thing on this dashboard
   * should stay "we could not deliver your messages".
   */
  let rising = $derived(delta !== null && delta.value > 0);
  let falling = $derived(delta !== null && delta.value < 0);
</script>

<Card.Root class="relative h-full gap-3">
  <!-- The tile's colour, stated once at the top edge and fading out: enough to
       pair the tile with its chart, not enough to read as a status. -->
  <div
    class="absolute inset-x-0 top-0 h-[3px]"
    style="background: linear-gradient(to right, {color}, transparent)"
    aria-hidden="true"
  ></div>

  <Card.Header class="grid-cols-[auto_1fr_auto] items-center gap-x-2.5">
    <span
      class="flex size-8 items-center justify-center rounded-xl"
      style="background-color: color-mix(in oklab, {color} 14%, transparent)"
      aria-hidden="true"
    >
      <Icon class="size-4" style="color: {color}" />
    </span>
    <span class="text-sm font-medium text-muted-foreground">{label}</span>

    {#if delta}
      <span
        class="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums {rising
          ? 'bg-primary/20 text-primary-ink'
          : 'bg-muted text-muted-foreground'}"
      >
        {#if rising}
          <TrendingUpIcon class="size-3" />
        {:else if falling}
          <TrendingDownIcon class="size-3" />
        {/if}
        {signed}
      </span>
    {/if}
  </Card.Header>

  <Card.Content class="flex flex-col gap-1.5">
    <!-- The display serif is the point of the tile: it is the one number on
         the page worth reading from across the counter. -->
    <p class="font-display text-4xl leading-none font-semibold tracking-tight">{value}</p>
    {#if delta && previousLabel}
      <p class="text-xs text-muted-foreground">
        {#if delta.ratio !== null}
          <span class="font-medium text-foreground">{percent.format(delta.ratio)}</span>
        {/if}
        vs {previousLabel}
      </p>
    {/if}
    {#if sub}
      <p class="text-xs leading-relaxed text-muted-foreground">{sub}</p>
    {/if}
  </Card.Content>

  <!-- Bled to the card's own edges, under everything it belongs to. The
       negative margins undo `Card.Content`'s padding and the card's bottom
       padding, which is what puts it on the edge rather than near it. -->
  {#if spark?.length}
    <div class="mt-auto -mb-(--card-spacing) pt-2">
      <Sparkline values={spark} form={sparkForm} {color} />
    </div>
  {:else if meter != null}
    <!-- `aria-hidden`: the fraction is stated as the headline number, and its
         two halves are stated in the line under it. -->
    <div class="mt-auto -mb-(--card-spacing) h-1.5 bg-muted pt-0" aria-hidden="true">
      <div
        class="h-full transition-[width] duration-500"
        style="width: {Math.max(0, Math.min(1, meter)) * 100}%; background-color: {color}"
      ></div>
    </div>
  {/if}
</Card.Root>
