<script lang="ts">
  import { formatCount } from '#lib/format.js';
  import { Badge, type BadgeVariant } from '#lib/components/ui/badge/index.js';
  import type { BroadcastSummary } from '#lib/server/broadcasts.js';

  let {
    broadcast,
    ground = false,
    figures = true
  }: {
    broadcast: BroadcastSummary;
    /** On the page's ground rather than a card: the plain chip takes the card fill. */
    ground?: boolean;
    /** The reach line beside the chip. The composer states its figures in its own card. */
    figures?: boolean;
  } = $props();

  // The fallback below is for a status the union does not know.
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
</script>

<div class="flex flex-wrap items-center gap-2">
  <Badge
    variant={ground && label.tone === 'plain' ? 'ground' : label.tone}
    lit={label.tone === 'ink'}
  >
    {label.text}
  </Badge>

  {#if figures && broadcast.run}
    <span class="text-caption text-muted-foreground tabular-nums">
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
        {formatCount(broadcast.progress.failed)} couldn’t be delivered
      </Badge>
    {/if}
  {/if}
</div>
