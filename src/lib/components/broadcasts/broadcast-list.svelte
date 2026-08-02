<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import BroadcastStatus from './broadcast-status.svelte';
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
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone
    })
  );
  const num = new Intl.NumberFormat('en-US');
</script>

<Card.Root>
  <Card.Header class="flex-row items-start justify-between gap-4">
    <div>
      <Card.Title>Broadcasts</Card.Title>
      <Card.Description>
        A one-off message to your VIP list — with an offer, or just news.
        {num.format(recipients)} guest{recipients === 1 ? '' : 's'} would receive it today.
      </Card.Description>
    </div>
    <Button href="{basePath}/new" size="sm">
      <PlusIcon />
      New broadcast
    </Button>
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Name</Table.Head>
            <Table.Head>Subject</Table.Head>
            <Table.Head>Status</Table.Head>
            <Table.Head>Sent</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each broadcasts as b (b.id)}
            <Table.Row>
              <Table.Cell class="font-medium">
                <a href="{basePath}/{b.id}" class="underline underline-offset-2">{b.name}</a>
              </Table.Cell>
              <Table.Cell class="text-muted-foreground">{b.subject}</Table.Cell>
              <Table.Cell><BroadcastStatus broadcast={b} showCounts /></Table.Cell>
              <Table.Cell class="text-muted-foreground">
                {#if b.sentAt}
                  {day.format(new Date(b.sentAt))}
                {:else if b.scheduledFor}
                  Scheduled for {day.format(new Date(b.scheduledFor))}
                {:else}
                  —
                {/if}
              </Table.Cell>
            </Table.Row>
          {:else}
            <Table.Row>
              <Table.Cell colspan={4} class="text-center text-muted-foreground">
                No broadcasts yet.
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </Card.Content>
</Card.Root>
