<script lang="ts">
  import { countOf, formatCount } from '#lib/format.js';
  import { USE_WORDING, type Redemption } from '#lib/redemption.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import type { CampaignStatus } from '#lib/server/db/schema.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
  import SendIcon from '@lucide/svelte/icons/send';
  import CampaignStatusBadge from './campaign-status.svelte';

  interface Broadcast {
    id: string;
    name: string;
    status: CampaignStatus;
    scheduledFor: Date | null;
    sentAt: Date | null;
    sent: number;
    failed: number;
    issued: number;
    used: number;
    /** A sending campaign's live run: its audience and who it still owes. */
    progress: { planned: number; owed: number } | null;
  }

  let {
    broadcasts,
    basePath,
    audience,
    sendable,
    timezone,
    paused,
    redemption,
  }: {
    /** Newest first. */
    broadcasts: Broadcast[];
    basePath: string;
    /** Guests reachable today on either channel. */
    audience: number;
    /** Whether this site has a provider for either channel. */
    sendable: boolean;
    /** The restaurant's zone: times render in it, not the viewer's. */
    timezone: string;
    paused: boolean;
    redemption: Redemption;
  } = $props();

  let day = $derived(
    zonedDateFormat(timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  );

  const ICONS: Record<CampaignStatus, typeof SendIcon> = {
    draft: PencilLineIcon,
    scheduled: CalendarClockIcon,
    sending: SendIcon,
    sent: CheckIcon,
    cancelled: BanIcon,
    active: SendIcon,
  };

  // A stopped campaign gets no date: its schedule is a send that will never happen.
  function when(b: Broadcast): string | null {
    if (b.sentAt) return `Sent ${day.format(b.sentAt)}`;
    if (b.status === 'scheduled' && b.scheduledFor) return `For ${day.format(b.scheduledFor)}`;
    return null;
  }

  function figures(b: Broadcast): string | null {
    if (b.status === 'sending' && b.progress) {
      const reached = Math.max(b.progress.planned - b.progress.owed, 0);
      return `${formatCount(reached)} of ${countOf(b.progress.planned, 'guest')} reached so far`;
    }
    if (b.sent === 0 && b.failed === 0) return null;
    // Messages, not guests: one guest can get an email and a text, so this outruns the audience.
    const parts = [`${countOf(b.sent, 'message')} sent`];
    if (b.failed) parts.push(`${formatCount(b.failed)} not delivered`);
    if (b.issued) parts.push(`${formatCount(b.used)} ${USE_WORDING[redemption].counted}`);
    return parts.join(' · ');
  }
</script>

<section class="flex flex-col gap-4" aria-labelledby="one-off">
  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <h2 id="one-off" class="font-display text-3xl text-balance">One-off campaigns</h2>
      <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-pretty text-muted-foreground">
        Write a message and send it to your VIP list once, with a gift or just news.
        {#if audience > 0}
          <span class="tabular-nums">{countOf(audience, 'guest')}</span> would get one today.
        {/if}
        {#if paused}
          <span class="text-destructive">Sending is paused.</span>
        {/if}
      </p>
    </div>
    <!-- The one lit control on this page, once there is somebody to write to. -->
    <div class="flex flex-col items-start gap-2 sm:items-end">
      <Button
        href="{basePath}/new"
        variant={audience > 0 ? 'cta' : 'cta-outline'}
        size="cta"
        aria-describedby={audience > 0 ? undefined : 'no-audience'}
      >
        New campaign
        {#if audience > 0}<ArrowRightIcon data-icon="inline-end" />{/if}
      </Button>
      {#if audience === 0}
        <p id="no-audience" class="text-caption text-muted-foreground">
          {sendable
            ? 'Once guests join, you can write to them here.'
            : 'This site cannot send messages yet. Ask your operator.'}
        </p>
      {/if}
    </div>
  </div>

  {#if broadcasts.length}
    <Card.Root class="gap-0 p-6 max-sm:px-4">
      <ul class="flex flex-col divide-y divide-muted">
        {#each broadcasts as b (b.id)}
          {const Icon = $derived(ICONS[b.status])}
          {const date = $derived(when(b))}
          {const line = $derived(figures(b))}
          {const filled = $derived(b.status === 'sent' || b.status === 'sending')}
          <!-- The link is stretched over the row, so its accessible name is the name alone. -->
          <li class="relative flex items-center gap-3.5 py-3.5 focus-ring-within">
            <span
              class={[
                'flex size-11 shrink-0 items-center justify-center rounded-xl',
                filled ? 'bg-foreground text-background' : 'bg-background',
              ]}
              aria-hidden="true"
            >
              <Icon class="size-5" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <a
                  href="{basePath}/{b.id}"
                  class="min-w-0 truncate text-small font-bold outline-none after:absolute after:inset-0"
                >
                  {b.name}
                </a>
                <CampaignStatusBadge status={b.status} {paused} />
              </div>
              {#if line || date}
                <p class="mt-1 text-caption text-muted-foreground tabular-nums">
                  {[date, line].filter(Boolean).join(' · ')}
                </p>
              {/if}
            </div>
            <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </li>
        {/each}
      </ul>
    </Card.Root>
  {:else}
    <Card.Root>
      <Empty.Root>
        <Empty.Header>
          <Empty.Media variant="icon"><SendIcon /></Empty.Media>
          <Empty.Title>No one-off campaigns yet</Empty.Title>
          <Empty.Description>
            A slow Tuesday, a new menu, a holiday special. Write it once and every VIP hears about
            it.
          </Empty.Description>
        </Empty.Header>
      </Empty.Root>
    </Card.Root>
  {/if}
</section>
