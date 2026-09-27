<script lang="ts">
  import { countOf } from '$lib/format';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import { Spinner } from '$lib/components/ui/spinner';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import type { FailedSendRow, RetryFailure } from '$lib/server/retries';
  import type { PageData } from './$types';

  // The messages that never reached their guest. A row that cannot be retried
  // says why in the button's place.
  let { data }: { data: PageData } = $props();

  let retrying = $state('');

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
    'review-request': 'Review request',
    'referral-invite': 'Referral invite'
  };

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
    'offer-clicked': 'Link already used',
    'offer-redeemed': 'Redeemed in store',
    'offer-not-clicked': 'Gift not used yet',
    'no-review-url': 'No review link set',
    'rate-limited': 'Daily retry limit reached',
    'send-failed': 'Failed again'
  };

  function retry(id: string): SubmitFunction {
    return () => {
      retrying = id;
      return async ({ result, update }) => {
        retrying = '';
        await update({ reset: false });
        if (result.type === 'success') toast.success('Sent.');
        else if (result.type === 'failure') toast.error(result.data?.message ?? 'Retry failed.');
      };
    };
  }
</script>

<Seo title="Failed sends" description="Messages this restaurant could not deliver." noindex />

<SectionHeading title="Failed sends">
  {#snippet description()}
    {#if data.sends.total}
      {countOf(data.sends.total, 'message')} did not reach their guest. A retry sends the same message
      on the same record.
    {:else}
      Nothing failed. Every message this restaurant sent reached its guest.
    {/if}
  {/snippet}
</SectionHeading>

{#if data.sends.rows.length}
  <Card.Root>
    <Card.Content>
      <ul class="flex flex-col divide-y divide-background">
        {#each data.sends.rows as row (row.id)}
          <li
            class="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 text-sm first:pt-0 last:pb-0"
          >
            <div class="flex min-w-0 flex-1 basis-64 flex-col gap-1">
              <p class="flex items-center gap-1.5 font-semibold">
                {#if row.channel === 'sms'}
                  <MessageSquareIcon class="size-3.5 shrink-0" aria-hidden="true" />
                {:else}
                  <MailIcon class="size-3.5 shrink-0" aria-hidden="true" />
                {/if}
                <span class="sr-only">{row.channel === 'sms' ? 'Text' : 'Email'}:</span>
                {KIND_LABELS[row.kind]} to {row.name}
              </p>
              <p class="font-mono text-[13px] break-all text-muted-foreground">{row.recipient}</p>
              <p>{row.error ?? 'Unknown error'}</p>
              <p class="text-[13px] text-muted-foreground">
                {row.campaignName} · {dateFormat.format(row.createdAt)}{row.sentAt
                  ? ' · after delivery'
                  : ''}{row.attempts > 1 ? ` · ${row.attempts} tries` : ''}
              </p>
            </div>
            {#if row.blockedReason}
              <span class="text-[13px] text-muted-foreground">
                {BLOCKED_LABELS[row.blockedReason]}
              </span>
            {:else}
              <form method="post" action="?/retry" use:enhance={retry(row.id)}>
                <input type="hidden" name="messageId" value={row.id} />
                <Button
                  type="submit"
                  variant="cta-outline"
                  size="cta-sm"
                  disabled={retrying !== ''}
                >
                  {#if retrying === row.id}<Spinner data-icon="inline-start" />{/if}
                  Retry<span class="sr-only">: {row.recipient}</span>
                </Button>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    </Card.Content>
  </Card.Root>

  <div class="mt-6">
    <Pager total={data.sends.total} page={data.sends.page} perPage={data.sends.perPage} />
  </div>
{:else if data.sends.total}
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>Nothing on this page</Empty.Title>
        <Empty.Description>That page number is past the end of the list.</Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button
          href="/admin/restaurants/{data.restaurant.id}/sends"
          variant="cta-outline"
          size="cta-sm"
        >
          Back to the first page
        </Button>
      </Empty.Content>
    </Empty.Root>
  </Card.Root>
{/if}
