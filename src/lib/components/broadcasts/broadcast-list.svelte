<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import CheckIcon from '@lucide/svelte/icons/check';
  import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
  import SendIcon from '@lucide/svelte/icons/send';
  import BroadcastStatus from './broadcast-status.svelte';
  import CampaignRow from './campaign-row.svelte';
  import { CARD, OUTLINE_BTN, SECTION_TEXT, SECTION_TITLE } from './lamp';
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

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree.
  let day = $derived(
    zonedDateFormat(timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  );
  const num = new Intl.NumberFormat('en-US');

  // Keyed by the closed union, so a sixth status is a compile error; the
  // render-site fallback stays because the column reaches this type through a cast.
  const ICONS: Record<BroadcastSummary['status'], typeof SendIcon> = {
    draft: PencilLineIcon,
    scheduled: CalendarClockIcon,
    sending: SendIcon,
    sent: CheckIcon,
    cancelled: BanIcon
  };

  // A stopped campaign gets no date: `cancelBroadcast` keeps `scheduledFor`,
  // and printing it would show a future date on a send that will never happen.
  function when(b: BroadcastSummary): { label: string; at: Date } | null {
    if (b.sentAt) return { label: 'Sent', at: new Date(b.sentAt) };
    if (b.status === 'scheduled' && b.scheduledFor)
      return { label: 'Scheduled for', at: new Date(b.scheduledFor) };
    return null;
  }
</script>

<section class="flex flex-col gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <h2 class={SECTION_TITLE}>One-time campaigns</h2>
      <p class="mt-2 {SECTION_TEXT}">
        Write a message and send it to your VIP list once, with an offer or just news.
        <span class="tabular-nums">{num.format(recipients)}</span>
        guest{recipients === 1 ? '' : 's'} would receive one today.
        {#if paused}
          <span class="text-destructive">Sending is paused.</span>
        {/if}
      </p>
    </div>
    <!-- The one lit control on this page. -->
    <Button href="{basePath}/new" variant="cta" size="cta">
      New one-time campaign
      <ArrowRightIcon />
    </Button>
  </div>

  {#if broadcasts.length}
    <div class="flex flex-col {CARD}">
      {#each broadcasts as b (b.id)}
        {@const sendTime = when(b)}
        <CampaignRow
          href="{basePath}/{b.id}"
          icon={ICONS[b.status] ?? SendIcon}
          filled={b.status === 'sent' || b.status === 'sending'}
          title={b.name}
          description={b.subject || b.smsBody || undefined}
        >
          {#snippet badge()}
            <BroadcastStatus broadcast={b} showCounts />
          {/snippet}
          {#snippet right()}
            {#if sendTime}
              <p
                class="hidden shrink-0 text-right text-[13px] whitespace-nowrap text-muted-foreground tabular-nums sm:block"
              >
                {sendTime.label}
                {day.format(sendTime.at)}
              </p>
            {/if}
          {/snippet}
        </CampaignRow>
      {/each}
    </div>
  {:else}
    <div class="flex flex-col items-center gap-3 px-6 py-12 text-center {CARD}">
      <span
        class="flex size-14 items-center justify-center rounded-xl bg-foreground text-background"
        aria-hidden="true"
      >
        <SendIcon class="size-6" />
      </span>
      <p class="text-lg font-bold">No one-time campaigns yet</p>
      <p class="max-w-md text-[15px] leading-relaxed text-muted-foreground">
        A slow Tuesday, a new menu, a holiday special. Write it once and every VIP hears about it.
      </p>
      <Button href="{basePath}/new" variant="outline" size="cta-sm" class="mt-1 {OUTLINE_BTN}">
        Write your first
      </Button>
    </div>
  {/if}
</section>
