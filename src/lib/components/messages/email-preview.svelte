<script lang="ts">
  /**
   * An email rendered as the guest's client would render it.
   *
   * An iframe with `sandbox=""` — every capability withheld, so the templates'
   * markup lays itself out in its own document without reaching the page around
   * it. Images still load, so a restaurant's logo shows in the preview exactly
   * as it will in the inbox. `bg-white` is only what shows while the document
   * loads — the shell paints its own cream canvas (`PALETTE.canvas` in
   * layout.ts); the frame around it is the one part that follows the app's theme.
   *
   * Shared with the broadcast composer's pane, which is the same iframe with
   * the same three attributes.
   */
  let {
    subject,
    html,
    class: className = 'h-130'
  }: { subject: string; html: string; class?: string } = $props();
</script>

<iframe
  title="Email preview: {subject}"
  srcdoc={html}
  sandbox=""
  class="w-full rounded-xl border bg-white {className}"
></iframe>
