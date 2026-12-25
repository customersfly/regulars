<script lang="ts">
  import { brand } from '#lib/brand.js';
  import Mark from './mark.svelte';

  /**
   * The site's wordmark: the lamp beside the name, set straight on the bar with no plate
   * behind it. The header and the phone menu share it, so the open menu's mark lands on
   * the closed one. `mono` draws the disc in `currentColor`, for a charcoal block.
   */
  let { mono = false, class: className }: { mono?: boolean; class?: string } = $props();
</script>

<span class={['inline-flex items-center gap-2 px-1.5 py-1.5 font-display text-xl', className]}>
  <Mark {mono} class="size-7" />
  {brand.name}
</span>
