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
    /**
     * The "you can close this page" pace paragraph. Editor-page copy — on a
     * list row it lands inline beside the name, telling the owner to close a
     * page they are not on — so the page that is the send asks for it and the
     * list does not.
     */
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
  // `remaining` when the page has it — recipients still owed something on any
  // channel, counted by the drain's own due rule — because `worked` is only a
  // floor: a settled email marks a guest worked while their text can stay
  // owed, so a both-channel run would read complete with texts still going
  // out. `worked` is the fallback for surfaces that don't pay for the count;
  // never `sent + failed`, whose halves overlap on a two-channel run and can
  // exceed the denominator.
  let done = $derived(
    broadcast.progress.remaining != null
      ? Math.max(total - broadcast.progress.remaining, 0)
      : broadcast.progress.worked
  );
  // A texting run drains a smaller batch per minute; quoting the email-only
  // pace at it would promise half the real wait.
  let perMinute = $derived(broadcastPerMinute(broadcast.channels));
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

{#if pace && broadcast.status === 'sending'}
  <p class="mt-2 text-xs text-muted-foreground">
    Sending continues on its own — you can close this page. Roughly
    {num.format(perMinute)} guests a minute.
    {#if total > done}
      About {Math.max(1, Math.ceil((total - done) / perMinute))} minute{(total - done) / perMinute >
      1
        ? 's'
        : ''} left.
    {/if}
  </p>
{/if}
