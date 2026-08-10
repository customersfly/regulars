<script lang="ts">
  import { enhance } from '$app/forms';
  import BackLink from '$lib/components/admin/back-link.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import type { FailedSendRow, RetryFailure } from '$lib/server/retries';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state('');
  let message = $derived(form && 'message' in form ? form.message : null);
  let retried = $derived(form && 'retried' in form);

  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  );

  const KIND_LABELS: Record<FailedSendRow['kind'], string> = {
    initial: 'Welcome / one-time campaign',
    reminder: 'Reminder',
    'review-request': 'Review request'
  };

  // Why the button is greyed out, short enough for a tooltip.
  const BLOCKED_LABELS: Record<RetryFailure, string> = {
    'not-failed': 'No longer failed',
    'already-retrying': 'Retrying now',
    'already-delivered': 'Already delivered',
    superseded: 'Duplicate of another attempt',
    cancelled: 'Campaign was stopped',
    paused: 'Restaurant is paused',
    'opted-out': 'Guest opted out',
    'not-configured': 'Sending not configured',
    'bad-number': 'Unusable phone number',
    'offer-missing': 'Offer no longer exists',
    'offer-expired': 'Offer expired',
    'offer-redeemed': 'Offer already redeemed',
    'offer-not-redeemed': 'Offer not redeemed',
    'no-review-url': 'No review link set',
    'rate-limited': 'Daily retry limit reached',
    'send-failed': 'Failed again'
  };

  function track(id: string) {
    return () => {
      submitting = id;
      return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
        submitting = '';
        await update({ reset: false });
      };
    };
  }
</script>

<Seo title="Failed sends" description="Messages this restaurant could not deliver." noindex />

<div class="flex flex-col gap-6">
  <BackLink href="/admin/restaurants/{data.restaurant.id}" label={data.restaurant.name} />

  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {:else if retried}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>Sent.</Alert.Description>
    </Alert.Root>
  {/if}

  <Card.Root>
    <Card.Header>
      <Card.Title>Failed sends</Card.Title>
      <Card.Description>
        {#if data.sends.total}
          {data.sends.total.toLocaleString()}
          {data.sends.total === 1 ? 'message' : 'messages'} did not reach their guest. Retrying sends
          the same message again on the same record.
        {:else}
          Everything this restaurant has sent reached its guest.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-6">
      <div class="overflow-x-auto">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head>Guest</Table.Head>
              <Table.Head>Message</Table.Head>
              <Table.Head>Failed</Table.Head>
              <Table.Head>Reason</Table.Head>
              <Table.Head class="text-right">Tries</Table.Head>
              <Table.Head></Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each data.sends.rows as row (row.id)}
              <Table.Row>
                <Table.Cell>
                  <div class="flex flex-col">
                    <span class="font-medium">{row.firstName}</span>
                    <span class="text-xs text-muted-foreground">{row.recipient}</span>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <div class="flex flex-col gap-1">
                    <span class="flex items-center gap-2">
                      {KIND_LABELS[row.kind]}
                      <Badge variant="outline" class="rounded-full">{row.channel}</Badge>
                    </span>
                    <span class="text-xs text-muted-foreground">
                      {row.campaignName}{row.offerCode ? ` · ${row.offerCode}` : ''}
                    </span>
                  </div>
                </Table.Cell>
                <Table.Cell class="whitespace-nowrap">
                  {dateFormat.format(row.createdAt)}
                </Table.Cell>
                <Table.Cell class="max-w-xs">
                  <span class="text-xs text-muted-foreground">{row.error ?? 'Unknown'}</span>
                  {#if row.sentAt}
                    <!-- The provider accepted it and then told us it bounced or
                         was marked as spam, which is a different failure from
                         one that never left. -->
                    <Badge variant="secondary" class="ml-1 rounded-full">After delivery</Badge>
                  {/if}
                </Table.Cell>
                <Table.Cell class="text-right tabular-nums">{row.attempts}</Table.Cell>
                <Table.Cell class="text-right">
                  {#if row.blockedReason}
                    <span class="text-xs text-muted-foreground">
                      {BLOCKED_LABELS[row.blockedReason]}
                    </span>
                  {:else}
                    <form method="post" action="?/retry" use:enhance={track(row.id)}>
                      <input type="hidden" name="messageId" value={row.id} />
                      <Button
                        type="submit"
                        variant="outline"
                        size="sm"
                        disabled={submitting !== ''}
                      >
                        {#if submitting === row.id}<Spinner />{/if}
                        Retry
                      </Button>
                    </form>
                  {/if}
                </Table.Cell>
              </Table.Row>
            {:else}
              <Table.Row>
                <Table.Cell colspan={6} class="text-center text-muted-foreground">
                  {data.sends.total ? 'Nothing on this page.' : 'Nothing failed.'}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>

      <Pager total={data.sends.total} page={data.sends.page} perPage={data.sends.perPage} />
    </Card.Content>
  </Card.Root>
</div>
