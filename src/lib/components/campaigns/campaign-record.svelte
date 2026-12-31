<script lang="ts">
  import type { RemoteForm } from '$app/server';
  import type { Snippet } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { countOf, formatCount, formatPercent } from '#lib/format.js';
  import { USE_WORDING, type Redemption } from '#lib/redemption.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import type { CampaignDetail } from '#lib/server/campaigns.js';
  import { formIssue } from '#lib/components/admin/issues.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { CHANNEL_LABELS } from './composer.svelte';
  import UndeliveredNotice from './undelivered-notice.svelte';

  /**
   * A one-off campaign once it has started: a record, never a form. How far it got (live while
   * it is sending), its runs, and exactly what went out.
   */
  let {
    slug,
    campaign,
    timezone,
    redemption,
    paused,
    cancel,
    preview,
  }: {
    slug: string;
    campaign: CampaignDetail;
    timezone: string;
    redemption: Redemption;
    /** The restaurant is paused: a campaign stopped partway waits for the pause to be lifted. */
    paused: boolean;
    cancel: Omit<RemoteForm<{ slug: string; id: string }, unknown>, 'for'>;
    preview: Snippet;
  } = $props();

  let stamp = $derived(
    zonedDateFormat(timezone, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  );
  let sending = $derived(campaign.status === 'sending');
  let live = $derived(campaign.runs.find((run) => run.status === 'running'));
  let reached = $derived(campaign.runs.reduce((n, run) => n + run.reached, 0));
  let planned = $derived(campaign.runs[0]?.plannedRecipients ?? 0);
  // Done is everyone the live run no longer owes; a closed run is done with all it reached.
  let done = $derived(live ? Math.max(live.plannedRecipients - (live.owed ?? 0), 0) : reached);
  let gift = $derived(campaign.gifts[0]);
  let wording = $derived(USE_WORDING[redemption]);
  let stopOpen = $state(false);

  // Joined in script: Svelte trims the space that opens an {#if} block, which ate the separator.
  function runLine(run: CampaignDetail['runs'][number]) {
    return [
      `${formatCount(run.reached)} of ${countOf(run.plannedRecipients, 'guest')} reached`,
      `${countOf(run.sent, 'message')} sent`,
      run.failed ? `${formatCount(run.failed)} not delivered` : '',
      run.skipped ? `${formatCount(run.skipped)} skipped` : '',
      run.pending ? `${formatCount(run.pending)} going out` : '',
      run.owed !== null ? `${formatCount(run.owed)} still to go` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  const RUN_STATUS = {
    running: { text: 'Running', tone: 'ink' },
    done: { text: 'Finished', tone: 'plain' },
    cancelled: { text: 'Stopped', tone: 'alert' },
  } as const;
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
  <Card.Root
    class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)] lg:col-start-2 lg:row-start-1"
  >
    <Card.Header>
      <Card.Title level={3}>
        {sending
          ? paused
            ? 'Paused partway'
            : 'Sending now'
          : campaign.status === 'cancelled'
            ? 'Stopped'
            : campaign.sentAt
              ? `Sent ${stamp.format(campaign.sentAt)}`
              : 'Sent'}
      </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-5">
      <dl class="flex flex-wrap gap-x-8 gap-y-4">
        <div class="flex flex-col-reverse gap-1">
          <dt class="text-caption text-muted-foreground">
            {sending && planned ? `of ${formatCount(planned)} guests` : 'guests reached'}
          </dt>
          <dd class="font-display text-5xl tabular-nums">
            {formatCount(sending ? done : reached)}
          </dd>
        </div>
        <div class="flex flex-col-reverse gap-1">
          <dt class="text-caption text-muted-foreground">messages delivered</dt>
          <dd class="font-display text-5xl tabular-nums">{formatCount(campaign.sent)}</dd>
        </div>
      </dl>

      {#if campaign.failed > 0}
        <UndeliveredNotice failed={campaign.failed} />
      {/if}

      {#if sending && planned}
        <!-- The figure is stated above; the bar is its picture. -->
        <div class="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            class="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none"
            style:width="{Math.min(done / planned, 1) * 100}%"
          ></div>
        </div>
      {/if}

      {#if gift && campaign.issued > 0}
        <p class="text-small text-muted-foreground tabular-nums">
          <span class="font-bold text-foreground">
            {campaign.rate === null ? '' : formatPercent(campaign.rate)}
          </span>
          {wording.rateLabel.toLowerCase()}: {formatCount(campaign.used)} of
          {countOf(campaign.issued, 'gift')} {wording.counted}.
        </p>
      {/if}

      {#if sending}
        <p class="text-caption leading-snug text-muted-foreground" aria-live="polite">
          {paused
            ? 'Your restaurant is paused, so nothing more goes out for now. This carries on from here when the pause is lifted.'
            : 'This page updates by itself, and sending carries on if you close it.'}
        </p>
        {#if formIssue(cancel)}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{formIssue(cancel)}</Alert.Description>
          </Alert.Root>
        {/if}
        <AlertDialog.Root bind:open={stopOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="cta-outline" size="cta-sm" class="w-full">
                Stop sending
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>Stop sending?</AlertDialog.Title>
              <AlertDialog.Description>
                Nobody else is reached once the batch going out now finishes. The
                {countOf(done, 'guest')} already reached keep their message and gift.
              </AlertDialog.Description>
            </AlertDialog.Header>
            <AlertDialog.Footer>
              <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
                Keep sending
              </AlertDialog.Cancel>
              <form
                {...cancel.enhance(async ({ submit }) => {
                  const stopped = await submit();
                  stopOpen = false;
                  if (stopped) toast.success('Stopped. Nobody else will be reached.');
                })}
              >
                <input {...cancel.fields.slug.as('hidden', slug)} />
                <AlertDialog.Action
                  type="submit"
                  variant="destructive"
                  size="cta-sm"
                  disabled={cancel.pending > 0}
                >
                  {#if cancel.pending > 0}<Spinner data-icon="inline-start" />{/if}
                  Stop it
                </AlertDialog.Action>
              </form>
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
      {:else if campaign.status === 'cancelled'}
        <p class="text-small leading-snug text-muted-foreground">
          {reached === 0
            ? 'It never went out.'
            : `${countOf(reached, 'guest')} got it before it stopped. Nobody else will.`}
        </p>
      {:else}
        <p class="text-small leading-snug text-pretty text-muted-foreground">
          To send again, make a new campaign, so each send keeps its own figures.
        </p>
        <Button
          href="/dashboard/{slug}/campaigns/new"
          variant="cta-outline"
          size="cta-sm"
          class="self-start"
        >
          New campaign
        </Button>
      {/if}

      {#if campaign.runs.length}
        <div class="flex flex-col gap-2 border-t border-muted pt-4">
          <h4 class="text-sm font-bold">{campaign.runs.length === 1 ? 'Its run' : 'Its runs'}</h4>
          <ul class="flex flex-col divide-y divide-muted">
            {#each campaign.runs as run (run.id)}
              {const state = $derived(
                paused && run.status === 'running'
                  ? ({ text: 'Paused', tone: 'alert' } as const)
                  : RUN_STATUS[run.status],
              )}
              <li class="flex flex-col gap-1.5 py-2.5 text-caption">
                <div class="flex flex-wrap items-center gap-2">
                  <Badge variant={state.tone} lit={state.tone === 'ink'} size="sm">
                    {state.text}
                  </Badge>
                  <span class="text-muted-foreground tabular-nums">
                    Started {stamp.format(run.startedAt)}{run.finishedAt
                      ? `, ended ${stamp.format(run.finishedAt)}`
                      : ''}
                  </span>
                </div>
                <p class="text-muted-foreground tabular-nums">{runLine(run)}</p>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </Card.Content>
  </Card.Root>

  <Card.Root
    class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)] lg:col-start-1 lg:row-start-1"
  >
    <Card.Header>
      <Card.Title level={3}>
        {campaign.runs.length ? 'What went out' : 'What would have gone out'}
      </Card.Title>
    </Card.Header>
    <Card.Content class="flex flex-col gap-5">
      <dl
        class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl bg-muted p-4 text-caption"
      >
        <dt class="font-bold">Send by</dt>
        <dd class="text-muted-foreground">{CHANNEL_LABELS[campaign.channels]}</dd>
        <dt class="font-bold">Gift</dt>
        <dd class="break-words text-muted-foreground">
          {gift ? `${gift.name} · ${gift.description}` : 'None, just news'}
        </dd>
      </dl>
      {@render preview()}
    </Card.Content>
  </Card.Root>
</div>
