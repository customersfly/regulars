<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SendIcon from '@lucide/svelte/icons/send';
  import BroadcastStatus from './broadcast-status.svelte';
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
  const ICONS: Record<string, typeof SendIcon> = {
    draft: PencilLineIcon,
    scheduled: CalendarClockIcon,
    sending: SendIcon,
    sent: CircleCheckIcon,
    cancelled: BanIcon
  };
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
      {@const Icon = ICONS[b.status] ?? SendIcon}
      <a
        href="{basePath}/{b.id}"
        class="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50"
      >
        <Icon class="size-5 shrink-0 text-muted-foreground" />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p class="text-sm font-medium">{b.name}</p>
            <BroadcastStatus broadcast={b} showCounts />
          </div>
          {#if b.subject}
            <p class="mt-0.5 truncate text-sm text-muted-foreground">{b.subject}</p>
          {/if}
        </div>
        <!-- The badge already says which kind of moment this is; the column
             only has to say when. Dropped on a narrow screen, where the name
             and status matter more than the timestamp. -->
        <div class="hidden shrink-0 text-right sm:block">
          {#if b.sentAt}
            <p class="text-xs text-muted-foreground tabular-nums">{day.format(new Date(b.sentAt))}</p>
          {:else if b.scheduledFor}
            <p class="text-xs text-muted-foreground tabular-nums">
              {day.format(new Date(b.scheduledFor))}
            </p>
          {/if}
        </div>
        <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" />
      </a>
    {:else}
      <div
        class="flex flex-col items-center gap-4 rounded-xl border border-dashed px-6 py-10 text-center"
      >
        <div class="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary-ink">
          <SendIcon class="size-5" />
        </div>
        <div class="max-w-sm">
          <p class="text-sm font-medium">You haven't sent any one-time campaigns yet.</p>
          <p class="mt-1 text-sm text-muted-foreground">
            A slow Tuesday, a new menu, a holiday special — write it once and every VIP hears
            about it.
          </p>
        </div>
        <Button href="{basePath}/new" variant="outline" size="sm">
          <PlusIcon />
          Write your first
        </Button>
      </div>
    {/each}
  </Card.Content>
</Card.Root>
