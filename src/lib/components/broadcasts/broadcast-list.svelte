<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Empty from '$lib/components/ui/empty';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SendIcon from '@lucide/svelte/icons/send';
  import UsersIcon from '@lucide/svelte/icons/users';
  import BroadcastStatus from './broadcast-status.svelte';
  import CampaignRow from './campaign-row.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  let {
    broadcasts,
    basePath,
    recipients,
    timezone,
    /** The restaurant is paused, so a send started now would be refused. */
    paused = false
  }: {
    broadcasts: BroadcastSummary[];
    basePath: string;
    recipients: number;
    /** The restaurant's IANA zone — send times render in it, not the viewer's. */
    timezone: string;
    paused?: boolean;
  } = $props();

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree —
  // the same rule as the dashboard's results.svelte.
  let day = $derived(
    zonedDateFormat(timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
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

<section class="flex flex-col gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">One-time campaigns</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        Write a message and send it to your VIP list once — with an offer, or just news.
      </p>
      <!-- The audience is the number this section is really about, so it is
           given its own line rather than buried at the end of a sentence:
           it is what an owner checks before deciding a send is worth writing. -->
      <p class="mt-2 flex items-center gap-1.5 text-sm font-medium">
        <UsersIcon class="size-4 text-primary-ink" />
        {num.format(recipients)} guest{recipients === 1 ? '' : 's'} would receive one today
        {#if paused}
          <span class="font-normal text-destructive">— but sending is paused</span>
        {/if}
      </p>
    </div>
    <Button href="{basePath}/new" class="rounded-full">
      <PlusIcon />
      New one-time campaign
    </Button>
  </div>

  <div class="flex flex-col gap-2">
    {#each broadcasts as b (b.id)}
      {@const sendTime = when(b)}
      <CampaignRow
        href="{basePath}/{b.id}"
        icon={ICONS[b.status] ?? SendIcon}
        accent={b.status === 'sending'}
        title={b.name}
        description={b.subject || b.smsBody || undefined}
      >
        {#snippet badge()}
          <BroadcastStatus broadcast={b} showCounts />
        {/snippet}
        {#snippet right()}
          {#if sendTime}
            <p
              class="hidden shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:block"
            >
              {sendTime.label}
              {day.format(sendTime.at)}
            </p>
          {/if}
        {/snippet}
      </CampaignRow>
    {:else}
      <Empty.Root class="rounded-2xl bg-card px-6 py-12 ring-1 ring-foreground/10">
        <Empty.Header>
          <Empty.Media variant="icon" class="size-14 rounded-2xl bg-primary/15 text-primary-ink">
            <SendIcon class="size-6" />
          </Empty.Media>
          <Empty.Title class="font-display text-lg font-semibold tracking-tight">
            No one-time campaigns yet
          </Empty.Title>
          <Empty.Description class="max-w-md leading-relaxed">
            A slow Tuesday, a new menu, a holiday special — write it once and every VIP hears about
            it.
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <Button href="{basePath}/new" variant="outline" class="rounded-full">
            <PlusIcon />
            Write your first
          </Button>
        </Empty.Content>
      </Empty.Root>
    {/each}
  </div>
</section>
