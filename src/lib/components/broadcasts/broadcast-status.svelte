<script lang="ts">
  import { broadcastPerMinute } from '$lib/constants';
  import { CHIP } from './lamp';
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

  // `live` is charcoal carrying the amber disc, the way the owner band marks a
  // running restaurant; the rest are quiet.

  const LABELS: Record<string, { text: string; tone: 'quiet' | 'live' | 'bad' }> = {
    draft: { text: 'Draft', tone: 'quiet' },
    scheduled: { text: 'Scheduled', tone: 'quiet' },
    sending: { text: 'Sending', tone: 'live' },
    sent: { text: 'Sent', tone: 'quiet' },
    cancelled: { text: 'Stopped', tone: 'bad' }
  };

  let label = $derived(LABELS[broadcast.status] ?? { text: broadcast.status, tone: 'quiet' });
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
  <span
    class="{CHIP} {label.tone === 'live'
      ? 'bg-foreground text-background'
      : label.tone === 'bad'
        ? 'bg-destructive/10 text-destructive'
        : 'bg-background text-foreground'}"
  >
    {#if label.tone === 'live'}
      <span class="size-[7px] rounded-full bg-primary"></span>
    {/if}
    {label.text}
  </span>

  {#if showCounts && broadcast.run}
    <span class="text-[13px] text-muted-foreground tabular-nums">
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
      <span class="{CHIP} bg-destructive/10 text-destructive">
        {num.format(broadcast.progress.failed)} couldn't be delivered
      </span>
    {/if}
  {/if}
</div>

{#if pace && broadcast.status === 'sending'}
  <p class="mt-2 text-[13px] leading-snug text-muted-foreground">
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
