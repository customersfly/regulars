<script lang="ts">
  import { page } from '$app/state';
  import { toast } from 'svelte-sonner';
  import { formatCount, formatPhone } from '#lib/format.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { formIssue } from '#lib/components/admin/issues.js';
  import ListToolbar from '#lib/components/admin/list-toolbar.svelte';
  import Pager from '#lib/components/admin/pager.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import type { MessageKind } from '#lib/server/db/schema.js';
  import { getSends, sendAgain } from './sends.remote';

  // The messages that never reached their guest. "Send again" goes through the normal claim
  // path; whatever happens, the toast says it and the list redraws.
  let id = $derived(page.params.id!);
  let query = $derived(page.url.searchParams.get('q')?.trim() ?? '');
  let pageNumber = $derived(
    Math.max(1, Math.trunc(Number(page.url.searchParams.get('page'))) || 1),
  );
  const data = $derived(await getSends({ id, q: query, page: pageNumber }));
  let list = $derived(data.sends);

  let base = $derived(`/admin/restaurants/${id}/sends`);
  // The row whose second copy is being confirmed, by id.
  let confirming = $state<string | null>(null);
  let date = $derived(
    zonedDateFormat(data.timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  );

  const KINDS: Record<MessageKind, string> = {
    welcome: 'Welcome',
    reminder: 'Reminder',
    'review-request': 'Review request',
    'referral-invite': 'Referral invite',
    'referral-reward': 'Referral reward',
    birthday: 'Birthday',
    broadcast: 'Campaign',
  };
</script>

<Seo title="Failed sends" description="Messages this restaurant could not deliver." noindex />

<SectionHeading title="Failed sends">
  {#snippet description()}
    {#if query}
      {formatCount(list.total)} failed {list.total === 1 ? 'send matches' : 'sends match'} “{
        query
      }”.
    {:else if list.total}
      {formatCount(list.total)}
      {list.total === 1 ? 'message' : 'messages'} did not reach their guest, newest first. Where
      sending again cannot help, the row says what would.
    {/if}
  {/snippet}
</SectionHeading>

{#if list.total || query}
  <ListToolbar search={{ query, clearHref: base }} />
{/if}

{#if list.rows.length}
  <!-- A list, not a table: below `md` each send stacks as a card, so the reason stays readable
       and the button stays on screen; from `md` the same rows line up under the heads. Every
     row is its own grid, so no column may size to its content. -->
  <Card.Root
    class="gap-0 py-0"
    style="--sends-cols: minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 1fr) 13rem"
  >
    <div
      class="hidden grid-cols-(--sends-cols) gap-4 border-b border-background px-6 py-3.5 text-xs font-bold text-muted-foreground md:grid"
      aria-hidden="true"
    >
      <span>Guest</span>
      <span>Why it failed</span>
      <span>Message</span>
    </div>
    <ul class="flex flex-col divide-y divide-background">
      {#each list.rows as row (row.id)}
        <li
          class="grid gap-x-4 gap-y-3 px-4 py-4 sm:px-6 md:grid-cols-(--sends-cols) md:items-start"
        >
          <div class="flex min-w-0 flex-col">
            <span class="font-semibold">{row.name}</span>
            <span class="text-caption break-words text-muted-foreground tabular-nums">
              {row.channel === 'sms' ? formatPhone(row.recipient) : row.recipient}
            </span>
          </div>
          <!-- The reason leads: it decides whether sending again can help. -->
          <div class="min-w-0">
            <p class="text-sm text-pretty">{row.reason}</p>
            <p class="mt-1 text-caption text-muted-foreground tabular-nums">
              {[date.format(row.createdAt), row.sentAt ? 'accepted, then returned' : '']
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div class="flex min-w-0 flex-col gap-1">
            <span class="flex items-center gap-1.5 text-sm">
              {#if row.channel === 'sms'}
                <MessageSquareIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
              {:else}
                <MailIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
              {/if}
              <span class="sr-only">{row.channel === 'sms' ? 'Text' : 'Email'}:</span>
              {KINDS[row.kind]}
            </span>
            <span class="text-caption text-muted-foreground">{row.campaignName}</span>
          </div>
          <div class="md:justify-self-end">
            {#if row.retry === 'futile'}
              <!-- No button: it would fail the same way, and some providers count the attempt. -->
              <p class="text-caption leading-snug text-pretty text-muted-foreground">
                Sending again would fail the same way. {row.next}
              </p>
            {:else}
              {@render sendAgainForm(row)}
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Card.Root>

  <div class="mt-6">
    <Pager total={list.total} page={list.page} perPage={list.perPage} />
  </div>
{:else if list.total || query}
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>
          {list.total ? 'Nothing on this page' : 'No failed send matches that'}
        </Empty.Title>
        <Empty.Description>
          {list.total
            ? 'That page number is past the end of the list.'
            : `No guest with a failed send has “${query}” in their name, email or phone.`}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button href={base} variant="cta-outline" size="cta-sm">
          {query ? 'Clear the search' : 'Back to the first page'}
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
        <Empty.Title>Nothing has failed</Empty.Title>
        <Empty.Description>
          A message that cannot reach its guest waits here for someone to send it again.
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  </Card.Root>
{/if}

{#snippet sendAgainForm(row: (typeof list.rows)[number])}
  {const again = $derived(sendAgain.for(row.id))}
  {const busy = $derived(again.pending > 0)}
  <form
    {...again.enhance(async ({ submit }) => {
      const done = await submit();
      confirming = null;
      if (!done || !again.result) {
        toast.error(formIssue(again) ?? 'That did not go through. Try again.');
        return;
      }
      const { result, message } = again.result;
      if (result === 'sent') toast.success(message);
      else if (result === 'failed') toast.error(message);
      else toast(message);
    })}
  >
    <input {...again.fields.restaurantId.as('hidden', id)} />
    {#if row.retry === 'may-duplicate'}
      <!-- It may already have arrived: a second copy is the risk, so it is asked first. -->
      <AlertDialog.Root
        open={confirming === row.id}
        onOpenChange={(open) => (confirming = open ? row.id : null)}
      >
        <AlertDialog.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="cta-outline" size="cta-sm" pending={busy}>
              {#if busy}<Spinner data-icon="inline-start" />{/if}
              Send again<span class="sr-only">: {row.name}</span>
            </Button>
          {/snippet}
        </AlertDialog.Trigger>
        <AlertDialog.Content>
          <AlertDialog.Header>
            <AlertDialog.Title>Send it to {row.name} again?</AlertDialog.Title>
            <AlertDialog.Description>
              The provider did not answer when it went out, so {row.name} may already have it.
              Sending again could give them a second copy{row.channel === 'sms'
                ? ', and a second text is charged'
                : ''}. If you can, ask the restaurant whether the guest got it first.
            </AlertDialog.Description>
          </AlertDialog.Header>
          <AlertDialog.Footer>
            <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
              Leave it listed
            </AlertDialog.Cancel>
            <!-- Portalled out of the form, so it submits the form by hand. -->
            <AlertDialog.Action
              type="button"
              variant="cta-charcoal"
              size="cta-sm"
              disabled={busy}
              onclick={() => again.element?.requestSubmit()}
            >
              {#if busy}<Spinner data-icon="inline-start" />{/if}
              Send a second copy
            </AlertDialog.Action>
          </AlertDialog.Footer>
        </AlertDialog.Content>
      </AlertDialog.Root>
    {:else}
      <Button type="submit" variant="cta-outline" size="cta-sm" pending={busy}>
        {#if busy}<Spinner data-icon="inline-start" />{/if}
        Send again<span class="sr-only">: {row.name}</span>
      </Button>
    {/if}
  </form>
{/snippet}
