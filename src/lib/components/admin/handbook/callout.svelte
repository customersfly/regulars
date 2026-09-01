<script lang="ts">
  import * as Alert from '$lib/components/ui/alert';
  import InfoIcon from '@lucide/svelte/icons/info';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { Snippet } from 'svelte';

  /**
   * The one thing on this page that interrupts the prose.
   *
   * A `trap` is something cheap to get wrong and expensive to undo — a slug
   * that cannot be changed, an offer link that answers 404 — and a `note` is
   * something merely worth not scrolling past. Both render the same shape and
   * differ only by glyph, which is the point: the page has one interruption,
   * not two competing ones.
   *
   * Deliberately never `variant="destructive"`. `setup-gaps.svelte` states the
   * rule for the console — red that is permanent teaches the eye to skip the
   * thing it marks — and a reference page carries its warnings on every visit,
   * forever, which is the same mistake at larger scale. Keep the count on the
   * page low for the same reason: past a handful, a callout stops marking
   * anything.
   */
  let {
    tone = 'trap',
    title,
    children
  }: {
    tone?: 'trap' | 'note';
    title: string;
    children: Snippet;
  } = $props();
</script>

<Alert.Root class="my-4">
  {#if tone === 'trap'}
    <TriangleAlertIcon />
  {:else}
    <InfoIcon />
  {/if}
  <Alert.Title>{title}</Alert.Title>
  <Alert.Description>{@render children()}</Alert.Description>
</Alert.Root>
