<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  /**
   * The row every slide opens with: the zero-padded numeral, a short lamp rule,
   * the slide's name. Its own component because the opener and the closer are
   * full-bleed and do not go through `slide-shell`, and three copies of a row
   * this small drift apart.
   */
  interface Props {
    eyebrow: string;
    /** 1-based position in the deck as rendered. */
    index: number;
    /** The charcoal slides need the light half of the pair. */
    tone?: 'light' | 'charcoal';
  }

  let { eyebrow, index, tone = 'light' }: Props = $props();
  const numeral = $derived(String(index).padStart(2, '0'));
</script>

<div
  use:reveal
  class={[
    'flex items-center gap-3 text-[0.8125rem] leading-none font-bold',
    tone === 'charcoal' ? 'text-card/70' : 'text-muted-foreground'
  ]}
>
  <span class="tabular-nums" aria-hidden="true">{numeral}</span>
  <span class="h-0.5 w-6 shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
  <p>{eyebrow}</p>
</div>
