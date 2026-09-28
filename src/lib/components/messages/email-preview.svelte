<script lang="ts">
  /**
   * An email rendered as the guest's client would render it: an iframe with
   * `sandbox=""`, every capability withheld. `class` sizes and frames the box.
   * Until the document paints, the frame is see-through and the placeholder
   * behind it shows; the email's shell paints its own canvas over it. No
   * script: a sandboxed frame's load cannot be read, and none is needed.
   */
  let {
    subject,
    html,
    class: className
  }: { subject: string; html: string; class: string } = $props();
</script>

<div class={['relative grid overflow-hidden', className]}>
  <p
    class="absolute inset-0 grid place-items-center bg-muted text-caption text-muted-foreground"
    aria-hidden="true"
  >
    Loading the email…
  </p>
  <iframe title="Email preview: {subject}" srcdoc={html} sandbox="" class="relative size-full"
  ></iframe>
</div>
