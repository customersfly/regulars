<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SendIcon from '@lucide/svelte/icons/send';
  import BroadcastStatus from './broadcast-status.svelte';
  import CampaignRow from './campaign-row.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  let {
    broadcasts,
    basePath,
    recipients,
    timezone
  }: {
    broadcasts: BroadcastSummary[];
    basePath: string;
    recipients: number;
    /** The restaurant's IANA zone — send times render in it, not the viewer's. */
    timezone: string;
  } = $props();

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree —
  // the same rule as the dashboard's results.svelte.
  let day = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  );
  const num = new Intl.NumberFormat('en-US');

  // One icon per status, so a scan down the list reads before the badges do.
  // Keyed by the closed union, so a sixth status is a compile error here
  // rather than a silently wrong icon; the render-site fallback stays because
  // the status column reaches this type through a cast, not a check.
  const ICONS: Record<BroadcastSummary['status'], typeof SendIcon> = {
    draft: PencilLineIcon,
    scheduled: CalendarClockIcon,
    sending: SendIcon,
    sent: CircleCheckIcon,
    cancelled: BanIcon
  };

  /**
   * The dated column, labelled — a bare timestamp cannot say whether it is
   * history or a commitment, and "Sent" next to "Scheduled for" is the
   * difference between the two rows that share a date. A stopped campaign
   * gets no date at all: `cancelBroadcast` keeps `scheduledFor`, and printing
   * it would show a future date on a send that will never happen.
   */
  function when(b: BroadcastSummary): { label: string; at: Date } | null {
    if (b.sentAt) return { label: 'Sent', at: new Date(b.sentAt) };
    if (b.status === 'scheduled' && b.scheduledFor)
      return { label: 'Scheduled for', at: new Date(b.scheduledFor) };
    return null;
  }
</script>

<Card.Root>
  <Card.Header class="flex-row items-start justify-between gap-4">
    <div>
      <Card.Title class="text-base">One-time campaigns</Card.Title>
      <Card.Description>
        Write a message and send it to your VIP list once — with an offer, or just news.
        {num.format(recipients)} guest{recipients === 1 ? '' : 's'} would receive it today.
      </Card.Description>
    </div>
    <Button href="{basePath}/new" size="sm">
      <PlusIcon />
      New one-time campaign
    </Button>
  </Card.Header>
  <Card.Content class="flex flex-col gap-2">
    {#each broadcasts as b (b.id)}
      {@const sendTime = when(b)}
      <CampaignRow
        href="{basePath}/{b.id}"
        icon={ICONS[b.status] ?? SendIcon}
        title={b.name}
        description={b.subject || b.smsBody || undefined}
      >
        {#snippet badge()}
          <BroadcastStatus broadcast={b} showCounts />
        {/snippet}
        {#snippet right()}
          {#if sendTime}
            <p class="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {sendTime.label} {day.format(sendTime.at)}
            </p>
          {/if}
        {/snippet}
      </CampaignRow>
    {:else}
      <Empty.Root class="border px-6 py-10">
        <Empty.Header>
          <Empty.Media variant="icon" class="size-12 rounded-2xl bg-primary/15 text-primary-ink">
            <SendIcon class="size-5" />
          </Empty.Media>
          <Empty.Title class="text-sm">You haven't sent any one-time campaigns yet.</Empty.Title>
          <Empty.Description>
            A slow Tuesday, a new menu, a holiday special — write it once and every VIP hears
            about it.
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <Button href="{basePath}/new" variant="outline" size="sm">
            <PlusIcon />
            Write your first
          </Button>
        </Empty.Content>
      </Empty.Root>
    {/each}
  </Card.Content>
</Card.Root>
