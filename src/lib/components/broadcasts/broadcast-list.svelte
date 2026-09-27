<script lang="ts">
  import { countOf } from '$lib/format';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import SendIcon from '@lucide/svelte/icons/send';
  import BroadcastStatus from './broadcast-status.svelte';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  let {
    broadcasts,
    basePath,
    recipients,
    timezone,
    paused
  }: {
    broadcasts: BroadcastSummary[];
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
      <h2 class="font-display text-3xl">One-time campaigns</h2>
      <p class="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground">
        Write a message and send it to your VIP list once, with an offer or just news.
        <span class="tabular-nums">{countOf(recipients, 'guest')}</span> would receive one today.
        {#if paused}
          <span class="text-destructive">Sending is paused.</span>
        {/if}
      </p>
    </div>
    <!-- The one lit control on this page. -->
    <Button href="{basePath}/new" variant="cta" size="cta">
      New one-time campaign
      <ArrowRightIcon data-icon="inline-end" />
    </Button>
  </div>

  {#if broadcasts.length}
    <Card.Root class="py-0">
      <ul class="flex flex-col divide-y divide-muted">
        {#each broadcasts as b (b.id)}
          {@const sent = when(b)}
          <!-- The link is stretched over the row, so its accessible name is the name alone. -->
          <li
            class="relative flex flex-col gap-1.5 px-4 py-3.5 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 sm:flex-row sm:items-center sm:gap-4"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <a
                  href="{basePath}/{b.id}"
                  class="min-w-0 truncate text-[15px] font-bold outline-none after:absolute after:inset-0"
                >
                  {b.name}
                </a>
                <BroadcastStatus broadcast={b} />
              </div>
              {#if b.subject || b.smsBody}
                <p class="mt-0.5 truncate text-[13px] text-muted-foreground">
                  {b.subject || b.smsBody}
                </p>
              {/if}
            </div>
            {#if sent}
              <p class="shrink-0 text-[13px] text-muted-foreground tabular-nums">{sent}</p>
            {/if}
          </li>
        {/each}
      </ul>
    </Card.Root>
  {:else}
    <Card.Root>
      <Empty.Root>
        <Empty.Header>
          <Empty.Media variant="icon">
            <SendIcon />
          </Empty.Media>
          <Empty.Title>No one-time campaigns yet</Empty.Title>
          <Empty.Description>
            A slow Tuesday, a new menu, a holiday special. Write it once and every VIP hears about
            it.
          </Empty.Description>
        </Empty.Header>
      </Empty.Root>
    </Card.Root>
  {/if}
</section>
