<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui';
  import { changeSentence } from './change';
  import { cn } from '#lib/utils.js';
  import Sparkline from './sparkline.svelte';
  import type { Delta, Range } from '#lib/dashboard/series.js';

  /**
   * One headline number with its time frame said beside it, its change over the
   * selected range, and a sparkline or meter. Each tile owns one slot of the
   * chart ramp (`SERIES`), and the chart plotting the same series uses the same.
   *
   * With `tab`, the tile is the tab that puts its series in the chart below:
   * bits-ui gives it `role="tab"`, `aria-selected` and arrow keys, and the
   * selected tile takes the rail's charcoal edge. Its name is the label and the
   * figure; the change is its description.
   *
   * `lit` is the one tile per screen that takes the lamp: the number the page
   * is about. Everything on it is charcoal, measured at 10.69:1 on the lamp.
   */
  let {
    label,
    value,
    /** Where the headline number starts counting, said beside it: "all time". */
    frame,
    /** A flow's total across the selected window, against the window before. */
    delta = null,
    /** The selected window, which the change is worded in. */
    range,
    sub,
    /** The selected window, one value per bucket, for the sparkline. */
    spark,
    sparkForm = 'bar',
    /** A fraction, 0 to 1, drawn as a filled bar: for the tile whose number is itself a ratio. */
    meter,
    /** The tile's slot of the chart ramp. Must clear 3:1 against the card. */
    color = 'var(--chart-2)',
    /** The screen's one lit tile. */
    lit = false,
    /** Said in place of the number when there is none yet: a ratio with nothing to divide. */
    empty,
    /** The series this tile selects; omitted for a tile that is not a tab. */
    tab,
    /** Two to a row on a phone (the results tiles): labels keep two lines and the sub line goes to the chart. */
    paired = false,
    class: className
  }: {
    label: string;
    value: string;
    frame?: string;
    delta?: Delta | null;
    range?: Range;
    sub?: string;
    spark?: readonly number[];
    sparkForm?: 'bar' | 'line';
    meter?: number | null;
    color?: string;
    lit?: boolean;
    empty?: string;
    tab?: string;
    paired?: boolean;
    class?: string;
  } = $props();

  const uid = $props.id();

  let change = $derived(delta && range ? changeSentence(delta, range) : '');

  // On the lit tile every drawing is charcoal: the ramp is measured against the card, not the lamp.
  let ink = $derived(lit ? 'var(--primary-foreground)' : color);
  let quiet = $derived(lit ? 'text-primary-foreground' : 'text-muted-foreground');

  let tile = $derived(
    cn(
      // A transparent edge on every tile, so the selected tab's charcoal one moves nothing,
      // and the focus ring (an outline) still shows outside it.
      'flex h-full w-full flex-col gap-3 overflow-hidden rounded-3xl border-2 border-transparent pt-4 text-left text-sm sm:pt-5',
      lit ? 'bg-primary text-primary-foreground' : 'bg-card text-card-foreground shadow-hard',
      tab && 'cursor-pointer transition-colors data-[state=active]:border-foreground',
      tab && (lit ? 'hover:bg-primary/90' : 'hover:bg-muted/60'),
      !spark?.length && meter == null && 'pb-4 sm:pb-5',
      className
    )
  );
</script>

<!-- Phrasing content only: as a tab the tile is a button. -->
{#snippet body()}
  <!-- Paired on a phone, two lines are kept for the label so the figures line up
       whether a label wraps or not. -->
  <span
    class={[
      'flex gap-2 px-4 sm:items-center sm:px-5',
      paired ? 'items-start max-sm:min-h-[2lh]' : 'items-center'
    ]}
  >
    {#if !lit}
      <span
        class={['size-2 shrink-0 rounded-full', paired && 'mt-[0.4em] sm:mt-0']}
        style="background-color: {color}"
        aria-hidden="true"
      ></span>
    {/if}
    <span class={['text-sm leading-snug font-medium', quiet]}>{label}</span>
  </span>

  <span class="flex flex-col gap-1.5 px-4 sm:px-5">
    {#if empty}
      <span class={['block pt-1 text-lg leading-snug font-bold', quiet]}>{empty}</span>
    {:else}
      <span class="flex flex-wrap items-baseline gap-x-2">
        <span class="font-display text-4xl tabular-nums sm:text-5xl">{value}</span>
        {#if frame}<span class={['text-caption', quiet]}>{frame}</span>{/if}
      </span>
    {/if}
    {#if change}
      <!-- The chart under the tiles says the selected series' change, so a phone
           keeps the four figures above the fold. -->
      <span
        id="{uid}-change"
        class={['text-caption leading-snug text-pretty tabular-nums max-sm:sr-only', quiet]}
      >
        {change}
      </span>
    {/if}
    {#if sub}
      <!-- Paired, it is said to a screen reader only on a phone, like the change, to keep the tiles even. -->
      <span class={['text-caption leading-snug text-pretty', paired && 'max-sm:sr-only', quiet]}>
        {sub}
      </span>
    {/if}
  </span>

  <!-- The drawing bleeds to the tile's bottom edge. -->
  {#if spark?.length}
    <span class="mt-auto block pt-1">
      <Sparkline values={spark} form={sparkForm} color={ink} />
    </span>
  {:else if meter != null}
    <!-- `aria-hidden`: the fraction is already stated as the headline number. -->
    <span
      class={['mt-auto block h-1.5', lit ? 'bg-primary-foreground/15' : 'bg-muted']}
      aria-hidden="true"
    >
      <span
        class="block h-full transition-[width] duration-500 motion-reduce:transition-none"
        style="width: {Math.max(0, Math.min(1, meter)) * 100}%; background-color: {ink}"
      ></span>
    </span>
  {/if}
{/snippet}

{#if tab}
  <TabsPrimitive.Trigger value={tab}>
    {#snippet child({ props })}
      <button
        {...props}
        class={tile}
        aria-label="{label}, {empty ?? value}{frame ? ` ${frame}` : ''}"
        aria-describedby={change ? `${uid}-change` : undefined}
      >
        {@render body()}
      </button>
    {/snippet}
  </TabsPrimitive.Trigger>
{:else}
  <div class={tile}>
    {@render body()}
  </div>
{/if}
