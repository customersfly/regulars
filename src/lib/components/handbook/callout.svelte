<script lang="ts">
  import InfoIcon from '@lucide/svelte/icons/info';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { Snippet } from 'svelte';

  /**
   * A `trap` is cheap to get wrong and expensive to undo; a `note` is merely worth not
   * scrolling past. Neither is red: permanent red teaches the eye to skip what it marks.
   */
  let {
    tone = 'trap',
    title,
    children,
  }: { tone?: 'trap' | 'note'; title: string; children: Snippet } = $props();

  const Icon = $derived(tone === 'trap' ? TriangleAlertIcon : InfoIcon);
</script>

<div class="my-2 flex gap-3 rounded-3xl bg-card px-4.5 py-4 shadow-hard">
  <Icon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
  <div class="min-w-0">
    <!-- The icon is the only visual difference, so the tone is said in words too. -->
    <p class="text-sm font-bold">
      <span class="sr-only">{tone === 'trap' ? 'Watch out: ' : 'Note: '}</span>{title}
    </p>
    <p class="mt-1 text-caption leading-relaxed text-muted-foreground">{@render children()}</p>
  </div>
</div>
