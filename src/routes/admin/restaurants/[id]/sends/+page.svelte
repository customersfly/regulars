<script lang="ts">
  import { enhance } from '$app/forms';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Empty from '$lib/components/ui/empty';
  import * as Table from '$lib/components/ui/table';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import type { FailedSendRow, RetryFailure } from '$lib/server/retries';
  import type { ActionData, PageData } from './$types';

  /**
   * The messages that never reached their guest, and the one control that can
   * do anything about it.
   *
   * The retry button is the point of the page, so it is the column the layout
   * is built around: every other cell exists to answer "should I press this?"
   * — who it was for, what it was, why it failed, how many times we have
   * already tried. A row that *cannot* be retried says why in the button's
   * place rather than showing a disabled control with no explanation.
   */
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
    'offer-clicked': 'Link already used',
    'offer-redeemed': 'Redeemed in store',
    'offer-not-clicked': 'Gift not used yet',
    'no-review-url': 'No review link set',
    'rate-limited': 'Daily retry limit reached',
    'send-failed': 'Failed again'
  };

  const number = new Intl.NumberFormat('en-US');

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

<!-- No description when there is nothing here: the empty state below already
     says the same sentence, and reading it twice in three lines is how a page
     that is fine ends up looking like a page reporting something. -->
{#if data.sends.total}
  <SectionHeading title="Failed sends">
    {#snippet description()}
      {number.format(data.sends.total)}
      {data.sends.total === 1 ? 'message' : 'messages'} did not reach their guest. Retrying sends the
      same message again on the same record — nothing is duplicated.
    {/snippet}
  </SectionHeading>
{:else}
  <SectionHeading title="Failed sends" />
{/if}

{#if message}
  <Alert.Root variant="destructive" class="mb-5">
    <CircleAlertIcon />
    <Alert.Description>{message}</Alert.Description>
  </Alert.Root>
{:else if retried}
  <Alert.Root class="mb-5">
    <CircleCheckIcon />
    <Alert.Description>Sent.</Alert.Description>
  </Alert.Root>
{/if}

{#if data.sends.rows.length}
  <div class="overflow-hidden rounded-xl border bg-card">
    <Table.Root>
      <Table.Header>
        <Table.Row class="bg-muted/40 hover:bg-muted/40">
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Guest
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Message
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Why it failed
          </Table.Head>
          <Table.Head
            class="w-40 text-right text-[11px] tracking-wide text-muted-foreground uppercase"
          >
            <span class="sr-only">Retry</span>
          </Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.sends.rows as row (row.id)}
          <Table.Row class="last:border-0">
            <Table.Cell class="py-3">
              <div class="flex flex-col">
                <span class="font-medium">{row.name}</span>
                <span class="font-mono text-xs text-muted-foreground">{row.recipient}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="py-3">
              <div class="flex flex-col gap-1">
                <span class="flex items-center gap-1.5">
                  <!-- The channel as its own glyph rather than the word in a
                       pill: it is the fact that decides what "unusable
                       number" or "opted out" even means on the row beside it. -->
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
                <span class="text-xs text-muted-foreground">{row.campaignName}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="max-w-sm py-3 pr-6">
              <!-- Not red: the page is called Failed sends and the column is
                   called Why it failed, so a red sentence on every row colours
                   the whole table for a fact its own headings already carry. -->
              <p class="text-sm">{row.error ?? 'Unknown'}</p>
              <p class="mt-0.5 text-xs text-muted-foreground">
                {dateFormat.format(row.createdAt)}
                {#if row.sentAt}
                  <!-- The provider accepted it and then told us it bounced or
                       was marked as spam, which is a different failure from
                       one that never left. -->
                  · after delivery
                {/if}
                <!-- The attempt count folded in rather than given a column of
                     its own: a column three characters wide, mostly reading
                     "1", was what squeezed the sentence beside it. -->
                {#if row.attempts > 1}
                  · <span class="tabular-nums">{row.attempts}</span> tries
                {/if}
              </p>
            </Table.Cell>
            <Table.Cell class="py-3 text-right">
              {#if row.blockedReason}
                <span class="text-xs text-muted-foreground">
                  {BLOCKED_LABELS[row.blockedReason]}
                </span>
              {:else}
                <form method="post" action="?/retry" use:enhance={track(row.id)}>
                  <input type="hidden" name="messageId" value={row.id} />
                  <Button type="submit" variant="outline" size="sm" disabled={submitting !== ''}>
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
  <!-- Past the end of the list: a state with a way out, so it keeps the full
       treatment and the button. -->
  <Empty.Root>
    <Empty.Header>
      <Empty.Media variant="icon">
        <MailCheckIcon />
      </Empty.Media>
      <Empty.Title>Nothing on this page</Empty.Title>
      <Empty.Description>That page number is past the end of the list.</Empty.Description>
    </Empty.Header>
    <Empty.Content>
      <Button href="/admin/restaurants/{data.restaurant.id}/sends" variant="outline" size="sm">
        Back to the first page
      </Button>
    </Empty.Content>
  </Empty.Root>
{:else}
  <!-- The healthy state of this page is empty, and healthy should read as
       quiet: one line, not a box drawn as if something needed looking at. -->
  <p class="flex items-start gap-2 py-6 text-sm text-muted-foreground">
    <MailCheckIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span>
      Nothing failed. Every welcome, reminder and review request this restaurant has sent reached
      its guest.
    </span>
  </p>
{/if}
