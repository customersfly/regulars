<script lang="ts">
  import * as Card from '$lib/components/ui/card';
  import Sparkline from './sparkline.svelte';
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
   * Each tile owns one slot of the amber ramp, carried by the dot before its
   * label and by the sparkline — and the chart below that plots the same series
   * uses the same slot. That is what lets an owner glance from the "Link clicks"
   * tile to the "Link clicks" chart without reading either heading. The ramp is
   * one hue by design (decisions.md §16), so these read as depths of the same
   * colour rather than as a categorical palette; nothing here asks the reader
   * to tell two slots apart.
   *
   * The header is the label alone. An icon medallion and a delta pill used to
   * share its row, and at five across that squeezed the label onto two lines
   * and clipped the pill; the change now lives in the line under the number,
   * where it was already half-stated.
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

  // What `delta.value` is depends on the series. A level (reviews) reports net
  // change, so it is signed. A flow (signups, clicks) reports the window's
  // *total* — `flowDelta` — and printing that as "+38" beside "−5%" read as
  // growth and decline at once, when 38 was simply how many happened. A true
  // minus sign rather than a hyphen: at this size a hyphen reads as a dash.
  let signed = $derived(
    !delta
      ? ''
      : deltaKind === 'total'
        ? `${deltaFormat(delta.value)} this period`
        : `${delta.value > 0 ? '+' : delta.value < 0 ? '−' : ''}${deltaFormat(Math.abs(delta.value))}`
  );

  // The comparison in words, never as a second signed number: "+6 · −14%" on
  // the reviews tile read as a rise and a fall at once, when it meant six new
  // reviews, fewer than the window before. "up" and "down" cannot clash with
  // the sign in front of them.
  let compared = $derived(
    !delta || delta.ratio === null
      ? ''
      : delta.ratio > 0
        ? `up ${percent.format(delta.ratio)}`
        : delta.ratio < 0
          ? `down ${percent.format(-delta.ratio)}`
          : 'level'
  );

  /**
   * A rise gets the accent ink, anything else the quiet one.
   *
   * A decline is stated plainly rather than dressed up: the point of the tile is
   * to be worth trusting on the days it has bad news, or it is worth nothing on
   * the days it has good news. Which is also why a fall is muted rather than
   * red — a quiet week is not an error, and the one red thing on this dashboard
   * should stay "we could not deliver your messages".
   */
  // A flow's total is never negative, so for one of those "rising" is the
  // comparison with the window before, not the count itself.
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
    <!-- The display serif is the point of the tile: it is the one number on
         the page worth reading from across the counter. -->
    <p class="font-display text-4xl leading-none font-semibold tracking-tight">{value}</p>
    <!-- `text-sm` on a phone, `text-xs` beside a wider tile: this line is the
         one an owner between services came for, and 12px muted on a 390px
         screen made it the smallest thing on the page. -->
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
