<script lang="ts">
  import { Tabs as TabsPrimitive } from 'bits-ui';
  import { cn } from '#lib/utils.js';
  import Sparkline from './sparkline.svelte';

  /**
   * One headline number with its time frame beside it, its change in words, and a
   * sparkline or meter. Each tile owns one slot of the chart ramp, and the chart that
   * plots the same series uses the same.
   *
   * With `tab`, the tile is the tab that puts its series in the chart below (inside a
   * bits-ui `Tabs.Root`): the selected tile takes the rail's charcoal edge. Its name is
   * the label and the figure; the change is its description.
   *
   * `lit` is the one tile per screen that takes the lamp: everything on it is charcoal,
   * 10.69:1 on the lamp.
   */
  let {
    label,
    value,
    frame,
    change,
    sub,
    spark,
    sparkForm = 'bar',
    meter,
    color = 'var(--chart-2)',
    lit = false,
    empty,
    tab,
    paired = false,
    class: className,
  }: {
    label: string;
    value: string;
    /** Where the number starts counting, said beside it: "all time". */
    frame?: string;
    /** The change over the selected window, as a sentence that names its own frame. */
    change?: string;
    sub?: string;
    /** The selected window, one value per bucket. */
    spark?: readonly number[];
    sparkForm?: 'bar' | 'line';
    /** A fraction, 0 to 1, drawn as a filled bar, for a tile whose number is a ratio. */
    meter?: number | null;
    /** The tile's slot of the chart ramp. Must clear 3:1 against the card. */
    color?: string;
    lit?: boolean;
    /** Said in place of the number when there is none yet. */
    empty?: string;
    /** The series this tile selects; omitted for a tile that is not a tab. */
    tab?: string;
    /** Two to a row on a phone: labels keep two lines and the sub line goes to the chart. */
    paired?: boolean;
    class?: string;
  } = $props();

  const uid = $props.id();

  // On the lit tile every drawing is charcoal: the ramp is measured against the card.
  let ink = $derived(lit ? 'var(--primary-foreground)' : color);
  let quiet = $derived(lit ? 'text-primary-foreground' : 'text-muted-foreground');

  let tile = $derived(
    cn(
      // A transparent edge on every tile, so the selected tab's charcoal one moves nothing.
      'flex h-full w-full flex-col gap-3 overflow-hidden rounded-3xl border-2 border-transparent pt-4 text-left text-sm sm:pt-5',
      lit ? 'bg-primary text-primary-foreground' : 'bg-card text-card-foreground shadow-hard',
      tab && 'cursor-pointer transition-colors data-[state=active]:border-foreground',
      tab && (lit ? 'hover:bg-primary/90' : 'hover:bg-muted/60'),
      !spark?.length && meter == null && 'pb-4 sm:pb-5',
      className,
    ),
  );
</script>

<!-- Phrasing content only: as a tab the tile is a button. -->
{#snippet body()}
  <span
    class={[
      'flex gap-2 px-4 sm:items-center sm:px-5',
      paired ? 'items-start max-sm:min-h-[2lh]' : 'items-center',
    ]}
  >
    {#if !lit}
      <span
        class={['size-2 shrink-0 rounded-full', paired && 'mt-[0.4em] sm:mt-0']}
        style:background-color={color}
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
      <!-- The chart under the tiles says the selected change, so a phone keeps the figures above the fold. -->
      <span
        id="{uid}-change"
        class={['text-caption leading-snug text-pretty tabular-nums max-sm:sr-only', quiet]}
      >
        {change}
      </span>
    {/if}
    {#if sub}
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
    <!-- The fraction is already the headline number. -->
    <span
      class={['mt-auto block h-1.5', lit ? 'bg-primary-foreground/15' : 'bg-muted']}
      aria-hidden="true"
    >
      <span
        class="block h-full transition-[width] duration-500 motion-reduce:transition-none"
        style:width="{Math.max(0, Math.min(1, meter)) * 100}%"
        style:background-color={ink}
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
