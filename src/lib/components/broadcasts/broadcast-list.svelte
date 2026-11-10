<script lang="ts">
  import { countOf } from '#lib/format.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
  import SendIcon from '@lucide/svelte/icons/send';
  import BroadcastStatus from './broadcast-status.svelte';
  import Pager from '#lib/components/admin/pager.svelte';
  import type { Paged } from '#lib/server/admin-lists.js';
  import type { BroadcastSummary } from '#lib/server/broadcasts.js';

  let {
    broadcasts,
    basePath,
    recipients,
    timezone,
    paused
  }: {
    /** One page of them; the pager below walks the rest. */
    broadcasts: Paged<BroadcastSummary>;
    basePath: string;
    recipients: number;
    /** The restaurant's IANA zone: send times render in it, not the viewer's. */
    timezone: string;
    paused: boolean;
  } = $props();

  let day = $derived(
    zonedDateFormat(timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  );

  // Keyed by the closed union, so a sixth status is a compile error; the
  // render-site fallback stays because the column reaches this type through a cast.
  const ICONS: Record<BroadcastSummary['status'], typeof SendIcon> = {
    draft: PencilLineIcon,
    scheduled: CalendarClockIcon,
    sending: SendIcon,
    sent: CheckIcon,
    cancelled: BanIcon
  };

  // A stopped campaign gets no date: it keeps `scheduledFor`, a send that will never happen.
  function when(b: BroadcastSummary): string | null {
    if (b.sentAt) return `Sent ${day.format(b.sentAt)}`;
    if (b.status === 'scheduled' && b.scheduledFor) {
      return `Scheduled for ${day.format(b.scheduledFor)}`;
    }
    return null;
  }
</script>

<section class="flex flex-col gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <h2 class="font-display text-3xl text-balance">One-time campaigns</h2>
      <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-pretty text-muted-foreground">
        Write a message and send it to your VIP list once, with an offer or just news.
        {#if recipients > 0}
          <span class="tabular-nums">{countOf(recipients, 'guest')}</span> would receive one today.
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
        variant={recipients > 0 ? 'cta' : 'cta-outline'}
        size="cta"
        aria-describedby={recipients > 0 ? undefined : 'no-recipients'}
      >
        New one-time campaign
        {#if recipients > 0}<ArrowRightIcon data-icon="inline-end" />{/if}
      </Button>
      {#if recipients === 0}
        <p id="no-recipients" class="text-caption text-muted-foreground">
          Once guests join, you can write to them here.
        </p>
      {/if}
    </div>
  </div>

  {#if broadcasts.total}
    <Card.Root class="gap-0 p-6">
      <ul class="flex flex-col divide-y divide-muted">
        {#each broadcasts.rows as b (b.id)}
          {@const sent = when(b)}
          {@const Icon = ICONS[b.status] ?? SendIcon}
          {@const filled = b.status === 'sent' || b.status === 'sending'}
          <!-- The link is stretched over the row, so its accessible name is the name alone. -->
          <li class="relative flex items-center gap-3.5 py-3.5 focus-ring-within">
            <span
              class={[
                'flex size-11 shrink-0 items-center justify-center rounded-xl',
                filled ? 'bg-foreground text-background' : 'bg-background text-foreground'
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
                <BroadcastStatus broadcast={b} />
              </div>
              {#if b.subject || b.smsBody}
                <p class="mt-0.5 truncate text-caption text-muted-foreground">
                  {b.subject || b.smsBody}
                </p>
              {/if}
              {#if sent}
                <p class="mt-0.5 text-caption text-muted-foreground tabular-nums sm:hidden">
                  {sent}
                </p>
              {/if}
            </div>
            {#if sent}
              <p
                class="hidden shrink-0 text-right text-caption whitespace-nowrap text-muted-foreground tabular-nums sm:block"
              >
                {sent}
              </p>
            {/if}
            <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </li>
        {/each}
      </ul>
    </Card.Root>
    <Pager total={broadcasts.total} page={broadcasts.page} perPage={broadcasts.perPage} />
  {:else}
    <Card.Root class="items-center gap-3 px-6 py-12 text-center">
      <span
        class="flex size-14 items-center justify-center rounded-xl bg-foreground text-background"
        aria-hidden="true"
      >
        <SendIcon class="size-6" />
      </span>
      <h3 class="text-lg font-bold">No one-time campaigns yet</h3>
      <p class="max-w-md text-small leading-relaxed text-muted-foreground">
        A slow Tuesday, a new menu, a holiday special. Write it once and every VIP hears about it.
      </p>
    </Card.Root>
  {/if}
</section>
