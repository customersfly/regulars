<script lang="ts">
  import type { Snippet } from 'svelte';

  // An email preview with the two lines the template does not render for
  // itself: the sender and the subject the send actually sets.
  let { from, subject, children }: { from: string; subject: string; children: Snippet } = $props();
</script>

<div class="overflow-hidden rounded-2xl border bg-muted/40">
  <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b bg-card px-4 py-3 text-sm">
    <dt class="text-muted-foreground">From</dt>
    <dd class="truncate font-medium">{from}</dd>
    <dt class="text-muted-foreground">Subject</dt>
    <dd class="font-semibold text-pretty">{subject}</dd>
  </dl>
  {@render children()}
</div>
