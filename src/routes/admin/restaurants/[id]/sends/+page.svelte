<script lang="ts">
  import { countOf, formatPhone } from '#lib/format.js';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import { toast } from 'svelte-sonner';
  import Pager from '#lib/components/admin/pager.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import type { FailedSendRow, RetryFailure } from '#lib/server/retries.js';
  import { retry } from './sends.remote';
  import type { PageData } from './$types';

  // The messages that never reached their guest. A row that cannot be retried
  // says why in the button's place.
  let { data }: { data: PageData } = $props();

  // The row being retried: the others wait for it.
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
    // The row does not say which: its campaign's name, under the label, does.
    initial: 'Welcome or one-time',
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

  /** Where it was sent, as a person reads it. */
  const recipientOf = (row: FailedSendRow) =>
    row.channel === 'sms' ? formatPhone(row.recipient) : row.recipient;

  /** One row's retry: its own form instance, so its pending state and refusal are its own. */
  const retryOf = (id: string) => retry.for(id);

  // A success re-runs the load in place, page and filter kept. A redirect (a lapsed
  // session's login) is neither a success nor a refusal, so says nothing.
  function retried(id: string): Parameters<ReturnType<typeof retryOf>['enhance']>[0] {
    return async (form) => {
      retrying = id;
      try {
        if (await succeeded(form)) toast.success('Sent.');
        else if (form.fields.allIssues()?.length) {
          toast.error(formIssue(form) ?? 'Retry failed.');
        }
      } finally {
        retrying = '';
      }
    };
  }
</script>

<Seo title="Failed sends" description="Messages this restaurant could not deliver." noindex />

<!-- No description when there is nothing here: the quiet card below already says it. -->
{#if data.sends.total}
  <SectionHeading title="Failed sends">
    {#snippet description()}
      {countOf(data.sends.total, 'message')} did not reach their guest. A retry sends the same message
      on the same record, so nothing is duplicated.
    {/snippet}
  </SectionHeading>
{:else}
  <SectionHeading title="Failed sends" />
{/if}

<!-- Each row's form, once: the row is drawn twice (list and table) and a remote
     form takes one element, so both Retry buttons name it through `form=`. -->
{#each data.sends.rows as row (row.id)}
  {#if !row.blockedReason}
    {@const form = retryOf(row.id)}
    <form {...form.enhance(retried(row.id))} id="retry-{row.id}" hidden>
      <input {...form.fields.id.as('hidden', data.restaurant.id)} />
      <input {...form.fields.messageId.as('hidden', row.id)} />
    </form>
  {/if}
{/each}

<!-- The retry control, or why there is none, said in the button's place. -->
{#snippet retryCell(row: FailedSendRow)}
  {#if row.blockedReason}
    <span class="text-caption text-muted-foreground">{BLOCKED_LABELS[row.blockedReason]}</span>
  {:else}
    {@const pending = retryOf(row.id).pending > 0}
    <Button
      type="submit"
      form="retry-{row.id}"
      variant="cta-outline"
      size="cta-sm"
      {pending}
      disabled={retrying !== '' && retrying !== row.id}
    >
      {#if pending}<Spinner data-icon="inline-start" />{/if}
      Retry<span class="sr-only">: {row.recipient}</span>
    </Button>
  {/if}
{/snippet}

{#snippet message(row: FailedSendRow)}
  <span class="flex items-center gap-1.5">
    {#if row.channel === 'sms'}
      <MessageSquareIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    {:else}
      <MailIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    {/if}
    <span class="sr-only">{row.channel === 'sms' ? 'Text' : 'Email'}:</span>
    {KIND_LABELS[row.kind]}
  </span>
{/snippet}

{#snippet when(row: FailedSendRow)}
  {dateFormat.format(row.createdAt)}
  {#if row.sentAt}
    <!-- Accepted by the provider, then bounced or marked as spam. -->
    · after delivery
  {/if}
  {#if row.attempts > 1}
    · <span class="tabular-nums">{row.attempts}</span> tries
  {/if}
{/snippet}

{#if data.sends.rows.length}
  <!-- Below `md` a stacked row, not a table, as on Customers and Offers. -->
  <Card.Root class="p-5 md:hidden">
    <ul class="flex flex-col divide-y divide-background">
      {#each data.sends.rows as row (row.id)}
        <li class="flex flex-col gap-1.5 py-3.5 text-sm first:pt-0 last:pb-0">
          <div class="flex flex-col">
            <span class="font-semibold">{row.name}</span>
            <span class="text-caption break-all text-muted-foreground tabular-nums">
              {recipientOf(row)}
            </span>
          </div>
          <div>
            <p>{row.error ?? 'Unknown'}</p>
            <p class="text-caption text-muted-foreground tabular-nums">{@render when(row)}</p>
          </div>
          <div>
            {@render message(row)}
            <span class="block text-caption text-muted-foreground">{row.campaignName}</span>
          </div>
          <div class="mt-1">{@render retryCell(row)}</div>
        </li>
      {/each}
    </ul>
  </Card.Root>

  <Card.Root class="hidden py-0 md:flex">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Guest</Table.Head>
          <Table.Head>Why it failed</Table.Head>
          <Table.Head>Message</Table.Head>
          <Table.Head class="w-40 text-right"><span class="sr-only">Retry</span></Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.sends.rows as row (row.id)}
          <Table.Row>
            <Table.Cell>
              <div class="flex flex-col">
                <span class="font-semibold">{row.name}</span>
                <span class="text-caption text-muted-foreground">{recipientOf(row)}</span>
              </div>
            </Table.Cell>
            <!-- The reason leads: it is what decides whether to retry. `whitespace-normal`:
                 the table primitive sets nowrap, and an error is prose. -->
            <Table.Cell class="max-w-sm whitespace-normal">
              <p class="text-sm">{row.error ?? 'Unknown'}</p>
              <p class="mt-1 text-caption text-muted-foreground">{@render when(row)}</p>
            </Table.Cell>
            <Table.Cell>
              <div class="flex flex-col gap-1">
                {@render message(row)}
                <span class="text-caption text-muted-foreground">{row.campaignName}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="text-right">
              {@render retryCell(row)}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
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
{:else}
  <!-- The healthy state is empty, and healthy should read as quiet. -->
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><MailCheckIcon aria-hidden="true" /></Empty.Media>
        <Empty.Title>Nothing has failed.</Empty.Title>
      </Empty.Header>
    </Empty.Root>
  </Card.Root>
{/if}
