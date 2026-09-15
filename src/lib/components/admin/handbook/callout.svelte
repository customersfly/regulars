<script lang="ts">
  import * as Alert from '$lib/components/ui/alert';
  import InfoIcon from '@lucide/svelte/icons/info';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { Snippet } from 'svelte';

  // A `trap` is cheap to get wrong and expensive to undo; a `note` is merely
  // worth not scrolling past. Never `variant="destructive"`: permanent red
  // teaches the eye to skip the thing it marks.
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
