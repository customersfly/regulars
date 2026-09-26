<script lang="ts">
  import type { Snippet } from 'svelte';

  // One point of a slide's aside list: a charcoal dot on the first line's middle.
  let { children }: { children: Snippet } = $props();
</script>

<li class="flex items-start gap-3">
  <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground"></span>
  <span>{@render children()}</span>
</li>
