<script lang="ts">
  import type { Snippet } from 'svelte';

  // An email preview with the two lines the template does not render for
  // itself: the sender and the subject the send actually sets.
  let { from, subject, children }: { from: string; subject: string; children: Snippet } = $props();
</script>

<div class="overflow-hidden rounded-3xl bg-card shadow-hard">
  <dl
    class="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-border px-4 py-2.5 text-xs text-muted-foreground"
  >
    <dt class="font-bold text-foreground">From</dt>
    <dd class="mr-3 truncate">{from}</dd>
    <dt class="font-bold text-foreground">Subject</dt>
    <dd class="text-pretty">{subject}</dd>
  </dl>
  {@render children()}
</div>
