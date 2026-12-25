<script lang="ts">
  /**
   * An email as the guest's client shows it: the sender and subject the send sets, then the
   * message in a frame with every capability withheld (`sandbox=""`), so nothing in it runs or
   * navigates. The email paints its own canvas; until it does, the muted line behind shows.
   */
  let {
    from,
    subject,
    html,
    class: className = '',
  }: { from: string; subject: string; html: string; class?: string } = $props();
</script>

<div class={['overflow-hidden rounded-3xl bg-card shadow-hard', className]}>
  <dl
    class="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-border px-4 py-2.5 text-xs text-muted-foreground"
  >
    <dt class="font-bold text-foreground">From</dt>
    <dd class="mr-3 truncate">{from}</dd>
    <dt class="font-bold text-foreground">Subject</dt>
    <dd class="text-pretty">{subject}</dd>
  </dl>
  <div class="relative grid h-96 sm:h-130">
    <p
      class="absolute inset-0 grid place-items-center bg-muted text-caption text-muted-foreground"
      aria-hidden="true"
    >
      Opening the email
    </p>
    <iframe title="Email: {subject}" srcdoc={html} sandbox="" class="relative size-full"></iframe>
  </div>
</div>
