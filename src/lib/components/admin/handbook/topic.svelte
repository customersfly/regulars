<script lang="ts" module>
  /**
   * A topic's heading, which a `Step` sets beside its numbered chip. Below `lg`
   * the sticky contents bar sits under the site header, so a jump lands clear of both.
   */
  export const TOPIC_HEADING = 'text-xl font-bold text-balance max-lg:scroll-mt-28';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { HANDBOOK_TOPICS, type HandbookTopicId } from './topics';

  // One topic of a handbook section. `id` is written by the caller, not
  // derived: it is a rail target and `sections.spec.ts` reads it as a literal.
  // The heading is the registry's, never the caller's, so the contents list and
  // the heading are the same words.
  let { id, children }: { id: HandbookTopicId; children: Snippet } = $props();
</script>

<div class="flex flex-col gap-3">
  <h3 {id} data-handbook-anchor class={TOPIC_HEADING}>{HANDBOOK_TOPICS[id]}</h3>
  {@render children()}
</div>
