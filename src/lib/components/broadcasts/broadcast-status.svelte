<script lang="ts">
  import { Badge } from '$lib/components/ui/badge';
  import { BROADCAST_PER_MINUTE } from '$lib/constants';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  let { broadcast, showCounts = false }: { broadcast: BroadcastSummary; showCounts?: boolean } =
    $props();

  const num = new Intl.NumberFormat('en-US');

  const LABELS: Record<string, { text: string; variant: 'default' | 'secondary' | 'destructive' }> =
    {
      draft: { text: 'Draft', variant: 'secondary' },
      scheduled: { text: 'Scheduled', variant: 'secondary' },
      sending: { text: 'Sending', variant: 'default' },
      sent: { text: 'Sent', variant: 'secondary' },
      cancelled: { text: 'Stopped', variant: 'destructive' }
    };

  let label = $derived(LABELS[broadcast.status] ?? { text: broadcast.status, variant: 'secondary' });
  let total = $derived(broadcast.run?.plannedRecipients ?? 0);
  let done = $derived(broadcast.progress.sent + broadcast.progress.failed);
</script>

<div class="flex flex-wrap items-center gap-2">
  <Badge variant={label.variant} class="rounded-full">{label.text}</Badge>

  {#if showCounts && broadcast.run}
    <span class="text-sm text-muted-foreground">
      <!-- Recipients reached, not messages sent: a broadcast on both channels
           writes two rows per guest, and counting those against a denominator
           of guests reads as a bug however it is labelled. -->
      {num.format(broadcast.progress.sent)} reached
      {#if total > 0 && broadcast.status === 'sending'}
        of {num.format(total)}
      {/if}
      {#if broadcast.progress.smsSent > 0}
        · {num.format(broadcast.progress.smsSent)} texted
      {/if}
    </span>
    <!-- Failures are the only count worth interrupting for: everything else is
         either fine or still moving. -->
    {#if broadcast.progress.failed > 0}
      <Badge variant="destructive" class="rounded-full">
        {num.format(broadcast.progress.failed)} couldn't be delivered
      </Badge>
    {/if}
  {/if}
</div>

{#if showCounts && broadcast.status === 'sending'}
  <p class="mt-2 text-xs text-muted-foreground">
    Sending continues on its own — you can close this page. Roughly
    {num.format(BROADCAST_PER_MINUTE)} guests a minute.
    {#if total > done}
      About {Math.max(1, Math.ceil((total - done) / BROADCAST_PER_MINUTE))} minute{(total - done) /
        BROADCAST_PER_MINUTE >
      1
        ? 's'
        : ''} left.
    {/if}
  </p>
{/if}
