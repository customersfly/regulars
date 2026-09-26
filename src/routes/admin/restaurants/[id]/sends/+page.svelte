<script lang="ts">
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import Notice from '$lib/components/admin/notice.svelte';
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Table from '$lib/components/ui/table';
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import type { FailedSendRow, RetryFailure } from '$lib/server/retries';
  import type { ActionData, PageData } from './$types';

  // The messages that never reached their guest. A row that cannot be retried
  // says why in the button's place rather than showing a disabled control.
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
    'review-request': 'Review request',
    'referral-invite': 'Referral invite'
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
    'offer-clicked': 'Link already used',
    'offer-redeemed': 'Redeemed in store',
    'offer-not-clicked': 'Gift not used yet',
    'no-review-url': 'No review link set',
    'rate-limited': 'Daily retry limit reached',
    'send-failed': 'Failed again'
  };

  const number = new Intl.NumberFormat('en-US');

  function track(id: string): SubmitFunction {
    return () => {
      submitting = id;
      return async ({ update }) => {
        submitting = '';
        await update({ reset: false });
      };
    };
  }
</script>

<Seo title="Failed sends" description="Messages this restaurant could not deliver." noindex />

<!-- No description when there is nothing here: the empty state already says the same sentence. -->
{#if data.sends.total}
  <SectionHeading title="Failed sends">
    {#snippet description()}
      {number.format(data.sends.total)}
      {data.sends.total === 1 ? 'message' : 'messages'} did not reach their guest. Retrying sends the
      same message again on the same record. Nothing is duplicated.
    {/snippet}
  </SectionHeading>
{:else}
  <SectionHeading title="Failed sends" />
{/if}

{#if message}
  <Notice class="mb-5" tone="alert">{message}</Notice>
{:else if retried}
  <Notice class="mb-5">Sent.</Notice>
{/if}

{#if data.sends.rows.length}
  <div class="overflow-x-auto rounded-3xl bg-card shadow-hard">
    <Table.Root>
      <Table.Header>
        <Table.Row class="border-b-2 border-background hover:bg-transparent">
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Guest
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Message
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Why it failed
          </Table.Head>
          <Table.Head
            class="h-auto w-40 px-4 py-3.5 text-right text-xs font-bold text-muted-foreground"
          >
            <span class="sr-only">Retry</span>
          </Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.sends.rows as row (row.id)}
          <Table.Row class="border-background last:border-0 hover:bg-accent">
            <Table.Cell class="px-4 py-3.5 align-top">
              <div class="flex flex-col">
                <span class="font-semibold">{row.name}</span>
                <span class="font-mono text-[13px] text-muted-foreground">{row.recipient}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="px-4 py-3.5 align-top">
              <div class="flex flex-col gap-1">
                <span class="flex items-center gap-1.5">
                  {#if row.channel === 'sms'}
                    <MessageSquareIcon
                      class="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  {:else}
                    <MailIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {/if}
                  <span class="sr-only">{row.channel === 'sms' ? 'Text' : 'Email'}:</span>
                  {KIND_LABELS[row.kind]}
                </span>
                <span class="text-[13px] text-muted-foreground">{row.campaignName}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="max-w-sm px-4 py-3.5 align-top">
              <p class="text-sm">{row.error ?? 'Unknown'}</p>
              <p class="mt-1 text-[13px] text-muted-foreground">
                {dateFormat.format(row.createdAt)}
                {#if row.sentAt}
                  <!-- Accepted by the provider, then bounced or marked as spam. -->
                  · after delivery
                {/if}
                {#if row.attempts > 1}
                  · <span class="tabular-nums">{row.attempts}</span> tries
                {/if}
              </p>
            </Table.Cell>
            <Table.Cell class="px-4 py-3.5 text-right align-top">
              {#if row.blockedReason}
                <span class="text-[13px] text-muted-foreground">
                  {BLOCKED_LABELS[row.blockedReason]}
                </span>
              {:else}
                <form method="post" action="?/retry" use:enhance={track(row.id)}>
                  <input type="hidden" name="messageId" value={row.id} />
                  <Button
                    type="submit"
                    variant="outline"
                    size="cta-sm"
                    class={OUTLINE_BUTTON}
                    disabled={submitting !== ''}
                  >
                    {#if submitting === row.id}<Spinner />{/if}
                    Retry
                  </Button>
                </form>
              {/if}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>

  <div class="mt-6">
    <Pager total={data.sends.total} page={data.sends.page} perPage={data.sends.perPage} />
  </div>
{:else if data.sends.total}
  <!-- Past the end of the list. -->
  <div class="rounded-3xl bg-card p-8 text-center shadow-hard">
    <h3 class="text-xl font-bold">Nothing on this page</h3>
    <p class="mx-auto mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
      That page number is past the end of the list.
    </p>
    <div class="mt-5 flex justify-center">
      <Button
        href="/admin/restaurants/{data.restaurant.id}/sends"
        variant="outline"
        size="cta-sm"
        class={OUTLINE_BUTTON}
      >
        Back to the first page
      </Button>
    </div>
  </div>
{:else}
  <!-- The healthy state is empty, and healthy should read as quiet. -->
  <div class="rounded-3xl bg-card p-6 shadow-hard">
    <p class="flex items-start gap-2.5 text-[15px] leading-relaxed text-muted-foreground">
      <MailCheckIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        Nothing failed. Every welcome, reminder and review request this restaurant has sent reached
        its guest.
      </span>
    </p>
  </div>
{/if}
