<script lang="ts">
  /**
   * An email rendered as the guest's client would render it: an iframe with
   * `sandbox=""`, every capability withheld. `bg-white` only shows while the
   * document loads; the shell paints its own canvas. `class` sizes and frames it.
   */
  let {
    subject,
    html,
    class: className
  }: { subject: string; html: string; class: string } = $props();
</script>

<iframe
  title="Email preview: {subject}"
  srcdoc={html}
  sandbox=""
  class={['w-full bg-white', className]}
></iframe>
