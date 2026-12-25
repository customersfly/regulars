<script lang="ts">
  /**
   * An email as a guest's client renders it: a frame with `sandbox=""`, every capability
   * withheld, so nothing in the message can run or navigate. `class` sizes the box. The email
   * paints its own light canvas (`color-scheme: light`) in both themes.
   */
  let {
    subject,
    html,
    class: className,
  }: { subject: string; html: string; class?: string } = $props();
</script>

<iframe
  title="Email preview: {subject}"
  srcdoc={html}
  sandbox=""
  class={['block w-full rounded-xl border bg-muted', className]}
></iframe>
