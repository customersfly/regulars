<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';

  /**
   * The row every slide opens with: the zero-padded numeral, a short lamp rule, the slide's
   * name. Its own component because the charcoal opener and closer do not use the shell.
   */
  let {
    eyebrow,
    index,
    tone = 'light',
  }: { eyebrow: string; index: number; tone?: 'light' | 'charcoal' } = $props();

  const numeral = $derived(String(index).padStart(2, '0'));
</script>

<div
  {@attach reveal()}
  class={[
    'flex items-center gap-3 text-caption leading-none font-bold',
    tone === 'charcoal' ? 'text-card/70' : 'text-muted-foreground',
  ]}
>
  <span class="tabular-nums" aria-hidden="true">{numeral}</span>
  <span class="h-0.5 w-6 shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
  <p>{eyebrow}</p>
</div>
