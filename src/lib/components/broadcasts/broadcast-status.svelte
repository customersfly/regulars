<script lang="ts">
  import { formatCount, countOf } from '$lib/format';
  import { broadcastPerMinute } from '$lib/constants';
  import { Badge, type BadgeVariant } from '$lib/components/ui/badge';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  let {
    broadcast,
    pace = false
  }: {
    broadcast: BroadcastSummary;
    /** The editor's header: on the ground, with the "you can close this page" pace line. */
    pace?: boolean;
  } = $props();

  // Keyed by the closed union like the list's icons; the fallback below is for the cast column.
  const LABELS: Record<BroadcastSummary['status'], { text: string; tone: BadgeVariant }> = {
    draft: { text: 'Draft', tone: 'plain' },
    scheduled: { text: 'Scheduled', tone: 'plain' },
    sending: { text: 'Sending', tone: 'ink' },
    sent: { text: 'Sent', tone: 'plain' },
    cancelled: { text: 'Stopped', tone: 'alert' }
  };

  let label = $derived(
    LABELS[broadcast.status] ?? { text: broadcast.status, tone: 'plain' as const }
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
  let minutesLeft = $derived(Math.max(1, Math.ceil((total - done) / perMinute)));
</script>

<div class="flex flex-wrap items-center gap-2">
  <Badge
    variant={pace && label.tone === 'plain' ? 'ground' : label.tone}
    lit={label.tone === 'ink'}
  >
    {label.text}
  </Badge>

  {#if broadcast.run}
    <span class="text-[13px] text-muted-foreground tabular-nums">
      <!-- Recipients reached, not messages sent: a both-channel broadcast writes two rows per guest. -->
      {formatCount(broadcast.progress.sent)} reached
      {#if total > 0 && broadcast.status === 'sending'}
        of {formatCount(total)}
      {/if}
      {#if broadcast.progress.smsSent > 0}
        · {formatCount(broadcast.progress.smsSent)} texted
      {/if}
    </span>
    {#if broadcast.progress.failed > 0}
      <Badge variant="alert">
        {formatCount(broadcast.progress.failed)} couldn't be delivered
      </Badge>
    {/if}
  {/if}
</div>

{#if pace && broadcast.status === 'sending'}
  <p class="mt-2 text-[13px] leading-snug text-muted-foreground">
    Sending continues on its own. You can close this page. Roughly
    {formatCount(perMinute)} guests a minute.
    {#if total > done}
      About {countOf(minutesLeft, 'minute')} left.
    {/if}
  </p>
{/if}
