<script lang="ts">
  import MailIcon from '@lucide/svelte/icons/mail';

  /**
   * An email under its subject line, as a guest's client renders it: a frame with `sandbox=""`,
   * every capability withheld, so nothing in the message can run or navigate. `class` sizes the
   * frame. The email paints its own light canvas (`color-scheme: light`) in both themes.
   */
  let {
    subject,
    html,
    class: className,
  }: { subject: string; html: string; class?: string } = $props();
</script>

<div class="flex min-w-0 flex-col gap-2">
  <p class="flex items-center gap-1.5 text-caption text-muted-foreground">
    <MailIcon class="size-3.5 shrink-0" aria-hidden="true" />
    <span class="truncate">{subject || 'No subject yet'}</span>
  </p>
  <iframe
    title="Email preview: {subject}"
    srcdoc={html}
    sandbox=""
    class={['block w-full rounded-xl border bg-muted', className]}
  ></iframe>
</div>
