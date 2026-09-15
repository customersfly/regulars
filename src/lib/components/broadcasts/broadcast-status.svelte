<script lang="ts">
  import { Badge } from '$lib/components/ui/badge';
  import { broadcastPerMinute } from '$lib/constants';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  let {
    broadcast,
    showCounts = false,
    pace = false
  }: {
    broadcast: BroadcastSummary;
    showCounts?: boolean;
    /** The "you can close this page" pace paragraph; editor-page copy, not for a list row. */
    pace?: boolean;
  } = $props();

  const num = new Intl.NumberFormat('en-US');

  const LABELS: Record<string, { text: string; variant: 'default' | 'secondary' | 'destructive' }> =
    {
      draft: { text: 'Draft', variant: 'secondary' },
      scheduled: { text: 'Scheduled', variant: 'secondary' },
      sending: { text: 'Sending', variant: 'default' },
      sent: { text: 'Sent', variant: 'secondary' },
      cancelled: { text: 'Stopped', variant: 'destructive' }
    };

  let label = $derived(
    LABELS[broadcast.status] ?? { text: broadcast.status, variant: 'secondary' }
  );
  let total = $derived(broadcast.run?.plannedRecipients ?? 0);
  // `remaining` when the page has it, since `worked` is only a floor on a both-channel
  // run; never `sent + failed`, whose halves overlap and can exceed the denominator.
  let done = $derived(
    broadcast.progress.remaining != null
      ? Math.max(total - broadcast.progress.remaining, 0)
      : broadcast.progress.worked
  );
  // A texting run drains a smaller batch per minute.
  let perMinute = $derived(broadcastPerMinute(broadcast.channels));
</script>

<div class="flex flex-wrap items-center gap-2">
  <Badge variant={label.variant} class="rounded-full">{label.text}</Badge>

  {#if showCounts && broadcast.run}
    <span class="text-sm text-muted-foreground">
      <!-- Recipients reached, not messages sent: a both-channel broadcast writes two rows per guest. -->
      {num.format(broadcast.progress.sent)} reached
      {#if total > 0 && broadcast.status === 'sending'}
        of {num.format(total)}
      {/if}
      {#if broadcast.progress.smsSent > 0}
        · {num.format(broadcast.progress.smsSent)} texted
      {/if}
    </span>
    {#if broadcast.progress.failed > 0}
      <Badge variant="destructive" class="rounded-full">
        {num.format(broadcast.progress.failed)} couldn't be delivered
      </Badge>
    {/if}
  {/if}
</div>

{#if pace && broadcast.status === 'sending'}
  <p class="mt-2 text-xs text-muted-foreground">
    Sending continues on its own. You can close this page. Roughly
    {num.format(perMinute)} guests a minute.
    {#if total > done}
      About {Math.max(1, Math.ceil((total - done) / perMinute))} minute{(total - done) / perMinute >
      1
        ? 's'
        : ''} left.
    {/if}
  </p>
{/if}
