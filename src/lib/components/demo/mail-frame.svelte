<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * An email, in something shaped like the client it arrives in.
   *
   * The preview itself is a sandboxed iframe of the real template's HTML, and
   * an iframe on its own is a rectangle with no sender, no subject and no
   * indication that what is inside it is mail at all. The header strip is what
   * makes it read as an inbox rather than as an embedded page — and it carries
   * the two lines the template does not render for itself: who it comes from,
   * and the subject line the send actually sets.
   */
  let {
    from,
    subject,
    children
  }: { from: string; subject: string; children: Snippet } = $props();
</script>

<div class="overflow-hidden rounded-2xl border bg-muted/40">
  <div class="flex items-center gap-2 border-b bg-card px-4 py-2.5" aria-hidden="true">
    <span class="size-2.5 rounded-full bg-border"></span>
    <span class="size-2.5 rounded-full bg-border"></span>
    <span class="size-2.5 rounded-full bg-border"></span>
  </div>
  <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b bg-card px-4 py-3 text-sm">
    <dt class="text-muted-foreground">From</dt>
    <dd class="truncate font-medium">{from}</dd>
    <dt class="text-muted-foreground">Subject</dt>
    <dd class="font-semibold text-pretty">{subject}</dd>
  </dl>
  {@render children()}
</div>
