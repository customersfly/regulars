<script lang="ts">
  /**
   * One figure, at deck scale. Shared so the statistics slide and the block
   * comparison wear the same number: a deck that draws its evidence two ways
   * reads as two decks. A figure's source stays in the comment beside it.
   */
  interface Props {
    value: string;
    label: string;
    class?: string;
  }

  let { value, label, class: className }: Props = $props();
</script>

<!-- Charcoal, not amber. A deck carries a dozen of these and amber is the lamp:
     the one lit thing on a slide is a surface, never a run of figures. -->
<div class={className}>
  <p class="font-display text-[clamp(2rem,4.2vw,3rem)] leading-[0.85]">
    {value}
  </p>
  <p class="mt-2.5 text-sm leading-snug text-pretty text-muted-foreground">
    {label}
  </p>
</div>
