<script lang="ts" module>
  /** A topic's heading, which a `Step` sets beside its numbered chip. */
  export const TOPIC_HEADING = 'scroll-mt-24 text-[22px] font-bold';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  // One topic of a handbook section. `id` is written by the caller, not
  // derived: it is a rail target and `sections.spec.ts` reads it as a literal.
  let { id, title, children }: { id: string; title: string; children: Snippet } = $props();
</script>

<div class="flex flex-col gap-3">
  <h4 {id} data-handbook-anchor class={TOPIC_HEADING}>{title}</h4>
  {@render children()}
</div>
