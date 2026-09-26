<script lang="ts">
  import { formatCount, countOf } from '$lib/format';
  import { broadcastPerMinute } from '$lib/constants';
  import StatusChip, { type ChipTone } from './status-chip.svelte';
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

  // Keyed by the closed union like the list's icons; the fallback below is for the cast column.
  const LABELS: Record<BroadcastSummary['status'], { text: string; tone: ChipTone }> = {
    draft: { text: 'Draft', tone: 'quiet' },
    scheduled: { text: 'Scheduled', tone: 'quiet' },
    sending: { text: 'Sending', tone: 'live' },
    sent: { text: 'Sent', tone: 'quiet' },
    cancelled: { text: 'Stopped', tone: 'alert' }
  };

  let label = $derived(
    LABELS[broadcast.status] ?? { text: broadcast.status, tone: 'quiet' as const }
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
  <StatusChip tone={label.tone}>{label.text}</StatusChip>

  {#if showCounts && broadcast.run}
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
      <StatusChip tone="alert">
        {formatCount(broadcast.progress.failed)} couldn't be delivered
      </StatusChip>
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
