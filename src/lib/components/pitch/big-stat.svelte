<script lang="ts">
  /**
   * One figure, at deck scale. Shared so the statistics slide, the block
   * comparison and the ROI result wear the same number — a deck that draws its
   * evidence three ways reads as three decks.
   *
   * `note` is where a figure's source goes when it has to be visible; the study
   * stays in the comment beside the number as well.
   */
  interface Props {
    value: string;
    label: string;
    note?: string;
    size?: 'md' | 'lg';
    class?: string;
  }

  let { value, label, note, size = 'md', class: className }: Props = $props();

  const scale = $derived(
    size === 'lg' ? 'text-[clamp(3rem,7.5vw,5.5rem)]' : 'text-[clamp(2rem,4.2vw,3rem)]'
  );
</script>

<!-- Charcoal, not amber. A deck carries a dozen of these and amber is the lamp:
     the one lit thing on a slide is a surface, never a run of figures. -->
<div class={className}>
  <p class={['font-display leading-[0.85]', scale]}>
    {value}
  </p>
  <p class="mt-2.5 text-sm leading-snug text-pretty text-muted-foreground">
    {label}
  </p>
  {#if note}
    <p class="mt-1.5 text-xs leading-snug text-muted-foreground">{note}</p>
  {/if}
</div>
